const router = require('express').Router({ mergeParams: true });
const multer = require('multer');
const { authenticate, authorize } = require('../middleware/auth');
const modelFactory = require('../models');
const cloudinaryService = require('../services/CloudinaryService');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
}).single('layoutPlan');

router.post('/', authenticate, authorize(['admin']), (req, res) => {
  upload(req, res, async (error) => {
    if (error) {
      return res.status(400).json({
        success: false,
        error: error.code === 'LIMIT_FILE_SIZE' ? 'The layout plan must be 20 MB or smaller.' : error.message,
      });
    }
    if (!req.file || !req.file.size) {
      return res.status(400).json({ success: false, error: 'Please choose a non-empty layout plan file.' });
    }
    try {
      const exhibitor = await modelFactory.getModel('Exhibitor').findByPk(req.params.id, { attributes: ['id'] });
      if (!exhibitor) {
        return res.status(404).json({ success: false, error: 'Exhibitor not found.' });
      }
      const isImage = typeof req.file.mimetype === 'string' && req.file.mimetype.startsWith('image/');
      const result = await cloudinaryService.uploadFile(req.file.buffer, {
        folder: 'exhibitor-layout-plans',
        resource_type: isImage ? 'image' : 'raw',
      });
      if (!result.url || !result.publicId) {
        throw new Error('Incomplete layout plan upload response');
      }
      return res.status(201).json({
        success: true,
        data: {
          url: result.url,
          publicId: result.publicId,
          name: req.file.originalname || 'layout-plan',
          mimeType: req.file.mimetype || 'application/octet-stream',
        },
      });
    } catch (uploadError) {
      console.error('Layout plan upload failed:', uploadError.message);
      return res.status(502).json({ success: false, error: 'Unable to upload the layout plan. Please try again.' });
    }
  });
});

module.exports = router;
