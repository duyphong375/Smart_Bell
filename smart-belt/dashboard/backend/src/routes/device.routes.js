const router = require('express').Router();
const deviceController = require('../controllers/device.controller');

router.get('/', deviceController.getAll);
router.get('/discovered', deviceController.getDiscovered); // đặt trước /:id
router.get('/:id', deviceController.getById);
router.post('/', deviceController.create);
router.put('/:id', deviceController.update);
router.delete('/:id', deviceController.delete);
router.put('/:id/assign', deviceController.assign);
router.post('/:id/command', deviceController.sendCommand);

module.exports = router;
