const { Router } = require('express');

const router = Router();

router.get('/users', (request, response) => {
  response.json([{ id: 1, name: 'Ada' }]);
});

module.exports = router;
