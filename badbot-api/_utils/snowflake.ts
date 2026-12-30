// Discord snowflakes are decimal and currently 17-19 digits; the schema stores them in VarChar(25).
const SNOWFLAKE = /^\d{17,20}$/;

/** Guards values that are echoed into a response or used to address another service. */
export function isSnowflake(value: unknown): value is string {
  return typeof value === "string" && SNOWFLAKE.test(value);
}
