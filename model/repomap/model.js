// Dashboard model: the list of analyses, driven by schema.
// Field names match the rows returned by app/modules/analysis.
// The `class-name` of a column is what app/pages/common/theme.css styles it by.

module.exports = {
  model: 'dashboard',
  name: 'elpis-repomap',
  menu: [{
    key: 'analyses',
    name: 'Analyses',
    menuType: 'module',
    moduleType: 'schema',
    schemaConfig: {
      api: '/api/proj/analysis',
      schema: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            label: 'ID',
            tableOption: { visible: false },
          },
          repoName: {
            type: 'string',
            label: 'Repository',
            tableOption: { minWidth: 220, 'show-overflow-tooltip': true, 'class-name': 'col-repo' },
          },
          source: {
            type: 'string',
            label: 'Source',
            tableOption: { width: 110, 'class-name': 'col-source' },
          },
          commitShort: {
            type: 'string',
            label: 'Commit',
            tableOption: { width: 210, 'class-name': 'col-commit' },
          },
          status: {
            type: 'string',
            label: 'Status',
            tableOption: { width: 140, 'class-name': 'col-status' },
          },
          detail: {
            type: 'string',
            label: 'Detail',
            tableOption: { minWidth: 240, 'show-overflow-tooltip': true, 'class-name': 'col-detail' },
          },
          createdAt: {
            type: 'string',
            label: 'Created',
            tableOption: { width: 190, 'class-name': 'col-created' },
          },
        },
      },
      tableConfig: {
        headerButtons: [
          {
            label: 'New analysis',
            eventKey: 'showComponent',
            eventOption: { comName: 'newAnalysis' },
            type: 'primary',
          },
        ],
        rowButtons: [
          {
            label: 'Open',
            eventKey: 'showComponent',
            eventOption: { comName: 'openReport' },
            type: 'primary',
          },
        ],
      },
      componentConfig: {
        newAnalysis: { title: 'New analysis' },
        openReport: {},
        // The heading of the page; it also gives the rows their status colours (list-head.vue).
        listHead: {},
      },
    },
  }],
};
