// Mỗi file test tạo một app mới với SQLite trong RAM => test độc lập, không đụng dữ liệu thật.
process.env.NODE_ENV = "test";
const request = require("supertest");
const { openDatabase } = require("../src/db/database");
const { seed } = require("../src/db/seed");
const { createApp } = require("../src/app");

function setup() {
  const db = openDatabase(":memory:");
  seed(db);
  const app = createApp(db);
  const agent = request(app);

  async function login(role) {
    const creds = {
      admin: ["admin@freshstock.local", "Admin@123"],
      staff: ["staff@freshstock.local", "Staff@123"],
      viewer: ["viewer@freshstock.local", "Viewer@123"],
    }[role];
    const res = await agent.post("/api/v1/auth/login").send({ email: creds[0], password: creds[1] });
    return res.body;
  }

  return { db, app, agent, login };
}

module.exports = { setup };
