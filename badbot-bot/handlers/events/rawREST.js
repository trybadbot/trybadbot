const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

const getType = (raw) => {
	let route = raw.route.split("/").filter(r => r && !["DELETE","MODIFY", "DELETE_OLD", "DELETE_NEW"].includes(r));
	if(["interactions", "webhooks", "applications"].includes(route[0])) return route[0];
	return route[2]?.match(/^[0-9]+$/) === null ? route[2] : route[0];
};
module.exports = async (raw) => {
	//logger.info(`[REST ROW] type: ${getType(raw)} | method: ${raw.method} | route: ${raw.route} | latency: ${raw.latency} | statusCode: ${raw.resp.statusCode} | url: ${raw.url}`);
};
