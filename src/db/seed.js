// Dữ liệu mẫu: 3 tài khoản (admin/staff/viewer), danh mục và sản phẩm thực phẩm.
const bcrypt = require("bcryptjs");
const { transaction } = require("./database");

const USERS = [
  { email: "admin@freshstock.local", name: "Quản trị viên", password: "Admin@123", role: "admin" },
  { email: "staff@freshstock.local", name: "Nhân viên kho", password: "Staff@123", role: "staff" },
  { email: "viewer@freshstock.local", name: "Người xem", password: "Viewer@123", role: "viewer" },
];

const CATEGORIES = [
  { name: "Rau củ", description: "Rau xanh, củ quả tươi" },
  { name: "Trái cây", description: "Trái cây tươi theo mùa" },
  { name: "Thịt & hải sản", description: "Sản phẩm tươi sống, bảo quản lạnh" },
  { name: "Đồ khô", description: "Gạo, ngũ cốc, gia vị" },
  { name: "Sữa & trứng", description: "Sữa tươi, sữa chua, trứng" },
];

// [sku, name, categoryIndex, unit, price, quantity, reorderLevel, expiryInDays]
const PRODUCTS = [
  ["VEG-001", "Cải thìa Đà Lạt", 0, "kg", 28000, 120, 30, 5],
  ["VEG-002", "Cà rốt hữu cơ", 0, "kg", 32000, 18, 25, 14],
  ["VEG-003", "Bông cải xanh", 0, "kg", 45000, 60, 20, 7],
  ["VEG-004", "Khoai tây Lâm Đồng", 0, "kg", 25000, 300, 50, 30],
  ["FRU-001", "Xoài cát Hoà Lộc", 1, "kg", 65000, 80, 20, 6],
  ["FRU-002", "Thanh long ruột đỏ", 1, "kg", 38000, 12, 15, 10],
  ["FRU-003", "Bưởi da xanh", 1, "trái", 55000, 140, 40, 21],
  ["FRU-004", "Chuối già Nam Mỹ", 1, "nải", 30000, 95, 30, 5],
  ["MEA-001", "Thịt ba chỉ heo", 2, "kg", 135000, 45, 20, 3],
  ["MEA-002", "Ức gà phi lê", 2, "kg", 89000, 8, 15, 3],
  ["MEA-003", "Tôm thẻ tươi", 2, "kg", 210000, 30, 10, 2],
  ["MEA-004", "Cá basa phi lê", 2, "kg", 75000, 55, 20, 4],
  ["DRY-001", "Gạo ST25", 3, "bao 5kg", 180000, 200, 40, 365],
  ["DRY-002", "Nước mắm Phú Quốc", 3, "chai", 72000, 150, 30, 540],
  ["DRY-003", "Hạt điều rang muối", 3, "hộp", 155000, 22, 25, 180],
  ["DAI-001", "Sữa tươi thanh trùng 1L", 4, "hộp", 38000, 75, 30, 10],
  ["DAI-002", "Trứng gà ta", 4, "vỉ 10", 42000, 110, 40, 20],
  ["DAI-003", "Sữa chua không đường", 4, "lốc 4", 29000, 5, 20, 15],
];

function isoDateInDays(days) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function seed(db, { reset = false } = {}) {
  transaction(db, () => {
    if (reset) {
      for (const t of ["idempotency_keys", "stock_movements", "products", "categories", "refresh_tokens", "users"]) {
        db.exec(`DELETE FROM ${t}`);
      }
      db.exec("DELETE FROM sqlite_sequence");
    }
    const hasUsers = db.prepare("SELECT COUNT(*) AS n FROM users").get().n > 0;
    if (hasUsers) return;

    const insertUser = db.prepare("INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)");
    const userIds = USERS.map((u) =>
      Number(insertUser.run(u.email, u.name, bcrypt.hashSync(u.password, 10), u.role).lastInsertRowid)
    );

    const insertCategory = db.prepare("INSERT INTO categories (name, description) VALUES (?, ?)");
    const categoryIds = CATEGORIES.map((c) => Number(insertCategory.run(c.name, c.description).lastInsertRowid));

    const insertProduct = db.prepare(
      `INSERT INTO products (sku, name, category_id, unit, price, quantity, reorder_level, expiry_date, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertMovement = db.prepare(
      "INSERT INTO stock_movements (product_id, type, quantity, note, balance, created_by) VALUES (?, 'IN', ?, ?, ?, ?)"
    );
    for (const [sku, name, cat, unit, price, qty, reorder, expiry] of PRODUCTS) {
      const id = insertProduct.run(sku, name, categoryIds[cat], unit, price, qty, reorder, isoDateInDays(expiry), userIds[1]).lastInsertRowid;
      insertMovement.run(id, qty, "Tồn kho đầu kỳ", qty, userIds[1]);
    }
  });
}

module.exports = { seed, USERS };

// Chạy trực tiếp: `npm run seed` -> xoá dữ liệu cũ và nạp lại dữ liệu mẫu.
if (require.main === module) {
  const config = require("../config");
  const { openDatabase } = require("./database");
  const db = openDatabase(config.dbFile);
  seed(db, { reset: process.argv.includes("--reset") });
  console.log(`Seeded ${config.dbFile}`);
  for (const u of USERS) console.log(`  ${u.role.padEnd(6)} ${u.email} / ${u.password}`);
}
