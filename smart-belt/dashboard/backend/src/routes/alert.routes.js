const router = require('express').Router();
const alertController = require('../controllers/alert.controller');

router.get('/', alertController.getAll);
router.get('/stats', alertController.getStats);
router.put('/:id/resolve', alertController.resolve);
router.delete('/', alertController.clearHistory);
router.delete('/:id', alertController.remove);

module.exports = router;
