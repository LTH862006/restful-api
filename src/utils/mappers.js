// Chuyển dòng dữ liệu (snake_case trong DB) thành representation JSON (camelCase) trả cho client.
// Tách biệt "resource" (dữ liệu nội bộ) và "representation" (cái client nhìn thấy) — một ý chính của REST.

const toUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, createdAt: u.created_at });

const toCategory = (c) => ({
  id: c.id,
  name: c.name,
  description: c.description,
  ...(c.product_count !== undefined ? { productCount: c.product_count } : {}),
  createdAt: c.created_at,
  _links: {
    self: `/api/v1/categories/${c.id}`,
    products: `/api/v1/products?categoryId=${c.id}`,
  },
});

const toProduct = (p) => ({
  id: p.id,
  sku: p.sku,
  name: p.name,
  description: p.description,
  category: { id: p.category_id, name: p.category_name },
  unit: p.unit,
  price: p.price,
  quantity: p.quantity,
  reorderLevel: p.reorder_level,
  lowStock: p.quantity <= p.reorder_level,
  expiryDate: p.expiry_date,
  version: p.version,
  createdAt: p.created_at,
  updatedAt: p.updated_at,
  _links: {
    self: `/api/v1/products/${p.id}`,
    category: `/api/v1/categories/${p.category_id}`,
    stockMovements: `/api/v1/products/${p.id}/stock-movements`,
  },
});

const toMovement = (m) => ({
  id: m.id,
  productId: m.product_id,
  type: m.type,
  quantity: m.quantity,
  balance: m.balance,
  note: m.note,
  createdBy: m.created_by_name ? { id: m.created_by, name: m.created_by_name } : null,
  createdAt: m.created_at,
  _links: {
    self: `/api/v1/products/${m.product_id}/stock-movements/${m.id}`,
    product: `/api/v1/products/${m.product_id}`,
  },
});

module.exports = { toUser, toCategory, toProduct, toMovement };
