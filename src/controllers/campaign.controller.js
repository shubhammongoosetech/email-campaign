const service = require('../services/campaign.service');
const { success, paginated } = require('../utils/response');

// Each function here just calls the service and sends back the response.
// All business logic lives in the service layer.

const createCampaign = async (req, res) => {
  const campaign = await service.createCampaign(req.body);
  success(res, campaign, 'Campaign created.', 201);
};

const addRecipients = async (req, res) => {
  const result = await service.addRecipients(req.params.campaignId, req.body.recipients);
  success(res, result, `${result.length} recipient(s) added.`, 201);
};

const scheduleCampaign = async (req, res) => {
  const campaign = await service.scheduleCampaign(req.params.campaignId, req.body.scheduled_at);
  success(res, campaign, 'Campaign scheduled.');
};

const processCampaigns = async (req, res) => {
  const result = await service.processCampaigns();
  const message = result.processed > 0
    ? `${result.processed} campaign(s) processed.`
    : 'No campaigns due for processing.';
  success(res, result, message);
};

const listCampaigns = async (req, res) => {
  const { campaigns, pagination } = await service.listCampaigns(req.query);
  paginated(res, campaigns, pagination);
};

const getCampaignDetails = async (req, res) => {
  const campaign = await service.getCampaignDetails(req.params.campaignId);
  success(res, campaign, 'Campaign details.');
};

const getCampaignStatistics = async (req, res) => {
  const stats = await service.getCampaignStatistics(req.params.campaignId);
  success(res, stats, 'Campaign statistics.');
};

module.exports = {
  createCampaign,
  addRecipients,
  scheduleCampaign,
  processCampaigns,
  listCampaigns,
  getCampaignDetails,
  getCampaignStatistics,
};
