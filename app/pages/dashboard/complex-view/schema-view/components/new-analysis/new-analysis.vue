<template>
  <el-drawer v-model="isShow" direction="rtl" :destroy-on-close="true" :size="520">
    <template #header>
      <h3>New analysis</h3>
    </template>
    <template #default>
      <schema-form
        ref="formRef"
        v-loading="loading"
        :schema="formSchema"
      />
    </template>
    <template #footer>
      <el-button type="primary" :loading="loading" @click="save">Start</el-button>
    </template>
  </el-drawer>
</template>

<script setup>
import { ref, inject } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElNotification } from 'element-plus';
import $curl from '$elpisCommon/curl.js';
import SchemaForm from '$elpisWidgets/schema-form/schema-form.vue';

const { api } = inject('schemaViewData');
const router = useRouter();
const route = useRoute();

const name = 'newAnalysis';
const formRef = ref(null);
const isShow = ref(false);
const loading = ref(false);

const formSchema = {
  type: 'object',
  required: ['input'],
  properties: {
    input: {
      type: 'string',
      label: 'Repository',
      minLength: 1,
      createFormOption: {
        comType: 'input',
        placeholder: 'https://github.com/owner/repo or /absolute/local/path',
        required: true,
      },
    },
  },
};

// schema-form looks up options on `option` when used alone; mirror createFormOption.
for (const field of Object.values(formSchema.properties)) {
  field.option = field.createFormOption;
}

function show() {
  isShow.value = true;
}

function close() {
  isShow.value = false;
}

async function save() {
  if (loading.value || !formRef.value?.validate()) {
    return;
  }
  loading.value = true;
  const values = formRef.value.getValue();
  const res = await $curl({
    method: 'post',
    url: api.value,
    // The address is all an analysis needs. The language is picked on the report, where both are available.
    data: { input: values.input },
  });
  loading.value = false;

  if (!res?.success) {
    return;
  }

  ElNotification({ title: 'Analysis started', message: res.data?.repoName ?? 'Started', type: 'success' });
  close();
  router.push({
    path: '/view/dashboard/report',
    query: {
      proj_key: route.query.proj_key,
      id: res.data.id,
    },
  });
}

defineExpose({ name, show });
</script>
