const router = require('express').Router();
const controller = require('../controllers/campaign.controller');
const { validate } = require('../middleware/index');
const v = require('../validators/campaign.validator');

// POST /api/campaigns           — create a new campaign
router.post('/', validate(v.createCampaign), controller.createCampaign);

// POST /api/campaigns/process   — simulate sending all due campaigns
// NOTE: this route must come before /:campaignId or Express treats "process" as an ID
router.post('/process', controller.processCampaigns);

// GET  /api/campaigns           — list campaigns (paginated, filterable)
router.get('/', validate(v.listCampaigns, 'query'), controller.listCampaigns);

// GET  /api/campaigns/:id       — campaign details + recipients
router.get('/:campaignId', controller.getCampaignDetails);

// GET  /api/campaigns/:id/statistics — delivery stats
router.get('/:campaignId/statistics', controller.getCampaignStatistics);

// POST /api/campaigns/:id/recipients — add recipients to a draft campaign
router.post('/:campaignId/recipients', validate(v.addRecipients), controller.addRecipients);

// POST /api/campaigns/:id/schedule   — schedule a draft campaign
router.post('/:campaignId/schedule', validate(v.scheduleCampaign), controller.scheduleCampaign);

module.exports = router;
