const { Router } = require('express');
const db = require('../db');

const router = Router();
router.get('/', (req, res) => res.json(db.list()));
router.get('/:id', (req, res) => {
  const user = db.find(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json(user);
});
router.post('/', (req, res) => res.status(201).json(db.add(req.body)));
module.exports = router;
