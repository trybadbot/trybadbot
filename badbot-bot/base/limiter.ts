const redisInfo = require('./redis').redisInfo;
import Bottleneck from "bottleneck";

const limiter = {
	updateSlash : new Bottleneck({
		maxConcurrent: 1,
		minTime: 1000,
/*		id: `slash_${global.botnumber}`, // All limiters with the same id will be clustered together

		/!* Clustering options *!/
		datastore: "ioredis", // or "ioredis"
		clearDatastore: false,
		clientOptions: {
			...redisInfo,db: 8
		}*/
	}),
	getUser : new Bottleneck({
		maxConcurrent: 1,
		minTime: 1500,
		id: `a_get_rest_user_${global.botnumber}`, // All limiters with the same id will be clustered together

		/* Clustering options */
		datastore: "ioredis", // or "ioredis"
		clearDatastore: false,
		clientOptions: {
			...redisInfo,db: 8
		},
		expiration: 120 * 1000
	}),
	auditLog : new Bottleneck.Group({
		maxConcurrent: 1,
		minTime: 1200,
	}),
	roleChange : new Bottleneck.Group({
		maxConcurrent: 3,
		minTime: global.botnumber === 2 ? 5000 : 1002,
	}),
	logs : new Bottleneck.Group({
		maxConcurrent: 5,
		minTime: 5000
	}),
	deleteMessage : new Bottleneck.Group({
		maxConcurrent: 4,
		minTime: 1000
	}),
};
export default limiter;
module.exports = limiter;