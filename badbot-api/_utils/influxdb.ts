// import { InfluxDB, Point } from "@influxdata/influxdb-client";
// import configs from "../configs";

// export const influxPoints: Point[] = [];

// const client = new InfluxDB({
//   url: configs.database.influx.url,
//   token: configs.database.influx.token,
// });

// const writeApi = client.getWriteApi(configs.database.influx.org, configs.database.influx.bucket);

// writeApi.useDefaultTags({ location: "api" });

// setInterval(function () {
//   if (!influxPoints.length) return;

//   //console.log("Updating InfluxDB!", influxPoints.length, "points added.");
//   // Splice means we won't remove anything that is added while we are writing to the api. It's a bit slower but much safer.
//   //const points = influxPoints.splice(0, influxPoints.length);
//   //writeApi.writePoints(points);
// }, 60000);
