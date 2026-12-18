<template>
  <el-drawer v-model="isShow" direction="rtl" :destroy-on-close="true" :size="520" @opened="focusInput">
    <template #header>
      <h3>{{ t('new.title') }}</h3>
    </template>
    <template #default>
      <div ref="bodyRef" class="new-analysis" @keydown.enter.prevent="save">
        <p class="intro">{{ t('new.intro') }}</p>
        <schema-form
          ref="formRef"
          v-loading="loading"
          :schema="formSchema"
        />
        <ul class="forms">
          <li><span>{{ t('new.github') }}</span><code>https://github.com/owner/repo</code></li>
          <li><span>{{ t('new.local') }}</span><code>/absolute/path/to/project</code></li>
        </ul>
        <p class="note">
          {{ t('new.note') }}
        </p>
      </div>
    </template>
    <template #footer>
      <el-button :disabled="loading" @click="close">{{ t('new.cancel') }}</el-button>
      <el-button type="primary" :loading="loading" @click="save">{{ t('new.start') }}</el-button>
    </template>
  </el-drawer>
</template>

<script setup>
import { computed, ref, inject } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElNotification } from 'element-plus';
import $curl from '$elpisCommon/curl.js';
import SchemaForm from '$elpisWidgets/schema-form/schema-form.vue';
import { t } from '../../../../report/i18n.js';

const { api } = inject('schemaViewData');
const router = useRouter();
const route = useRoute();

const name = 'newAnalysis';
const formRef = ref(null);
const bodyRef = ref(null);
const isShow = ref(false);
const loading = ref(false);

const formSchema = computed(() => {
  const inputOption = {
    comType: 'input',
    placeholder: t('new.placeholder'),
    required: true,
  };
  return {
    type: 'object',
    required: ['input'],
    properties: {
      input: {
        type: 'string',
        label: t('new.label'),
        // No `minLength`: `required` already refuses an empty value, and elpis would add the rule to the placeholder.
        createFormOption: inputOption,
        // schema-form looks up options on `option` when used alone; mirror createFormOption.
        option: inputOption,
      },
    },
  };
});

function show() {
  isShow.value = true;
}

/** The drawer is open to type one thing: the cursor is put there. */
function focusInput() {
  bodyRef.value?.querySelector('input')?.focus();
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

  ElNotification({ title: t('new.startedTitle'), message: res.data?.repoName ?? t('new.startedMessage'), type: 'success' });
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

<style lang="less" scoped>
.intro {
  margin: 0 0 18px;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

.forms {
  list-style: none;
  margin: 4px 0 18px;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 12.5px;
}

.forms li {
  display: flex;
  align-items: center;
  gap: 10px;
}

.forms span {
  width: 52px;
  flex-shrink: 0;
  color: var(--el-text-color-placeholder);
}

.forms code {
  padding: 3px 8px;
  border-radius: 6px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
  color: var(--el-text-color-regular);
  overflow-wrap: anywhere;
}

.note {
  margin: 0;
  padding-top: 16px;
  border-top: 1px solid var(--el-border-color-lighter);
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
</style>
