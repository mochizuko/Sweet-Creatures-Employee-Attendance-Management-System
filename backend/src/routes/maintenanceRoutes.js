// Maintenance: data that changes over time (government contribution rates, positions, departments).
// Admin only.
const express = require('express');
const { authenticate, authorize } = require('../middleware/authMiddleware');
const { wrap, idParam } = require('../utils/http');
const rates = require('../services/rateService');
const positions = require('../services/positionService');
const departments = require('../services/departmentService');

const router = express.Router();
router.use(authenticate, authorize('Admin'));

router.get('/rates', wrap(async (req, res) => res.json({ success: true, data: await rates.list() })));
router.post('/rates', wrap(async (req, res) =>
  res.status(201).json({ success: true, data: await rates.save(req.body || {}, req.user.id) })));

router.get('/positions', wrap(async (req, res) => res.json({ success: true, data: await positions.listAll() })));
router.post('/positions', wrap(async (req, res) =>
  res.status(201).json({ success: true, data: await positions.add((req.body || {}).name) })));
router.patch('/positions/:id', wrap(async (req, res) =>
  res.json({ success: true, data: await positions.setActive(idParam(req), Boolean((req.body || {}).isActive)) })));

router.get('/departments', wrap(async (req, res) => res.json({ success: true, data: await departments.listAll() })));
router.post('/departments', wrap(async (req, res) =>
  res.status(201).json({ success: true, data: await departments.add((req.body || {}).name) })));
router.patch('/departments/:id', wrap(async (req, res) =>
  res.json({ success: true, data: await departments.setActive(idParam(req), Boolean((req.body || {}).isActive)) })));

module.exports = router;
