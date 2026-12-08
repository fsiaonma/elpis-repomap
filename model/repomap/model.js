// Dashboard model: the list of analyses, driven by schema.
// Field names match the rows returned by app/modules/analysis.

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
            tableOption: { minWidth: 200, 'show-overflow-tooltip': true },
          },
          source: {
            type: 'string',
            label: 'Source',
            tableOption: { width: 100 },
          },
          commitShort: {
            type: 'string',
            label: 'Commit',
            tableOption: { width: 200 },
          },
          status: {
            type: 'string',
            label: 'Status',
            tableOption: { width: 100 },
          },
          detail: {
            type: 'string',
            label: 'Detail',
            tableOption: { minWidth: 280, 'show-overflow-tooltip': true },
          },
          createdAt: {
            type: 'string',
            label: 'Created',
            tableOption: { width: 220 },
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
            plain: true,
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
      },
    },
  }],
};
