const config = require("./config");
const { openDatabase } = require("./db/database");
const { seed } = require("./db/seed");
const { createApp } = require("./app");

const db = openDatabase(config.dbFile);
seed(db); // chỉ nạp dữ liệu mẫu nếu DB còn trống

const app = createApp(db);
app.listen(config.port, () => {
  console.log(`FreshStock API running at http://localhost:${config.port}`);
  console.log(`  Demo UI     : http://localhost:${config.port}/`);
  console.log(`  Swagger UI  : http://localhost:${config.port}/api-docs`);
  console.log(`  API root    : http://localhost:${config.port}/api/v1`);
  console.log(`  GraphQL     : POST http://localhost:${config.port}/graphql`);
});
