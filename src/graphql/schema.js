// Endpoint GraphQL (chỉ đọc) đặt cạnh REST API để SO SÁNH hai phong cách trong bài báo cáo:
//  - REST: nhiều endpoint, mỗi URL là một tài nguyên, server quyết định hình dạng response.
//  - GraphQL: một endpoint duy nhất (POST /graphql), client tự chọn trường cần lấy trong 1 request.
const { buildSchema } = require("graphql");

const schema = buildSchema(`
  type Category {
    id: Int!
    name: String!
    description: String
    products: [Product!]!
  }

  type StockMovement {
    id: Int!
    type: String!
    quantity: Int!
    balance: Int!
    note: String
    createdAt: String!
  }

  type Product {
    id: Int!
    sku: String!
    name: String!
    price: Float!
    unit: String!
    quantity: Int!
    reorderLevel: Int!
    lowStock: Boolean!
    expiryDate: String
    category: Category!
    stockMovements(last: Int = 5): [StockMovement!]!
  }

  type Query {
    products(search: String, categoryId: Int, lowStock: Boolean, limit: Int = 20): [Product!]!
    product(id: Int!): Product
    categories: [Category!]!
    me: User!
  }

  type User {
    id: Int!
    name: String!
    email: String!
    role: String!
  }
`);

function createRoot(db) {
  const categoryById = db.prepare("SELECT * FROM categories WHERE id = ?");
  const productById = db.prepare("SELECT * FROM products WHERE id = ?");

  // Resolver theo kiểu "object có hàm": các trường lồng nhau chỉ được truy vấn khi client yêu cầu.
  const category = (row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    products: () => db.prepare("SELECT * FROM products WHERE category_id = ? ORDER BY name").all(row.id).map(product),
  });
  const product = (row) => ({
    id: row.id,
    sku: row.sku,
    name: row.name,
    price: row.price,
    unit: row.unit,
    quantity: row.quantity,
    reorderLevel: row.reorder_level,
    lowStock: row.quantity <= row.reorder_level,
    expiryDate: row.expiry_date,
    category: () => category(categoryById.get(row.category_id)),
    stockMovements: ({ last }) =>
      db
        .prepare("SELECT * FROM stock_movements WHERE product_id = ? ORDER BY id DESC LIMIT ?")
        .all(row.id, Math.min(Math.max(last, 1), 50))
        .map((m) => ({ ...m, createdAt: m.created_at })),
  });

  return {
    products: ({ search, categoryId, lowStock, limit }) => {
      const where = [];
      const params = [];
      if (search) {
        where.push("(name LIKE ? OR sku LIKE ?)");
        params.push(`%${search}%`, `%${search}%`);
      }
      if (categoryId) {
        where.push("category_id = ?");
        params.push(categoryId);
      }
      if (lowStock) where.push("quantity <= reorder_level");
      const sql = `SELECT * FROM products ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id LIMIT ?`;
      return db.prepare(sql).all(...params, Math.min(Math.max(limit, 1), 100)).map(product);
    },
    product: ({ id }) => {
      const row = productById.get(id);
      return row ? product(row) : null;
    },
    categories: () => db.prepare("SELECT * FROM categories ORDER BY name").all().map(category),
    me: (args, context) => context.user,
  };
}

module.exports = { schema, createRoot };
