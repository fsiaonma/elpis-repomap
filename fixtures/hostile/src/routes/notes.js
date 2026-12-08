const { Router } = require('express');
const store = require('../store');

const router = Router();

router.get('/', (req, res) => {
  res.json(store.list());
});

router.post('/', (req, res) => {
  if (typeof req.body.text !== 'string' || req.body.text === '') {
    res.status(400).json({ error: 'text is required' });
    return;
  }
  res.status(201).json(store.add(req.body.text));
});

router.delete('/:id', (req, res) => {
  res.status(store.remove(Number(req.params.id)) ? 204 : 404).end();
});

module.exports = router;
