const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(cors());
app.use(express.json());

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_KEY
);

// GET /menu — all categories with their items
app.get('/menu', async (req, res) => {
  const { data: categories, error: catError } = await supabase
    .from('categories')
    .select('*')
    .order('display_order');

  if (catError) return res.status(500).json({ error: catError.message });

  const { data: items, error: itemError } = await supabase
    .from('menu_items')
    .select('*')
    .eq('is_available', true);

  if (itemError) return res.status(500).json({ error: itemError.message });

  const menu = categories.map(cat => ({
    ...cat,
    items: items.filter(item => item.category_id === cat.id)
  }));

  res.json(menu);
});

// POST /orders — place a new order
app.post('/orders', async (req, res) => {
  const { table_number, items } = req.body;

  if (!table_number || !items || items.length === 0) {
    return res.status(400).json({ error: 'table_number and items are required' });
  }

  const total_amount = items.reduce((sum, item) => sum + (item.price * item.quantity), 0);

  const { data: order, error: orderError } = await supabase
    .from('orders')
    .insert({ table_number, total_amount, status: 'new' })
    .select()
    .single();

  if (orderError) return res.status(500).json({ error: orderError.message });

  const orderItems = items.map(item => ({
    order_id: order.id,
    menu_item_id: item.menu_item_id,
    item_name: item.item_name,
    price: item.price,
    quantity: item.quantity,
    size: item.size || null
  }));

  const { error: itemsError } = await supabase
    .from('order_items')
    .insert(orderItems);

  if (itemsError) return res.status(500).json({ error: itemsError.message });

  res.json({ success: true, order_id: order.id });
});

// GET /orders/live — all active orders for staff dashboard
app.get('/orders/live', async (req, res) => {
  const { data, error } = await supabase
    .from('orders')
    .select(`*, order_items(*)`)
    .in('status', ['new', 'preparing'])
    .order('created_at', { ascending: true });

  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// PATCH /orders/:id/status — update order status
app.patch('/orders/:id/status', async (req, res) => {
  const { status } = req.body;
  const { id } = req.params;

  const { error } = await supabase
    .from('orders')
    .update({ status, updated_at: new Date() })
    .eq('id', id);

  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true });
});

// GET /sales/today — owner report
app.get('/sales/today', async (req, res) => {
  const today = new Date().toISOString().split('T')[0];

  const { data: orders, error } = await supabase
    .from('orders')
    .select(`*, order_items(*)`)
    .gte('created_at', `${today}T00:00:00`)
    .lte('created_at', `${today}T23:59:59`);

  if (error) return res.status(500).json({ error: error.message });

  const totalRevenue = orders.reduce((sum, o) => sum + o.total_amount, 0);
  const totalOrders = orders.length;

  const itemMap = {};
  orders.forEach(order => {
    order.order_items.forEach(item => {
      if (!itemMap[item.item_name]) itemMap[item.item_name] = 0;
      itemMap[item.item_name] += item.quantity;
    });
  });

  const topItems = Object.entries(itemMap)
    .sort((a, b) => b[1] - a[1])
    .map(([name, qty]) => ({ name, qty }));

  res.json({ totalRevenue, totalOrders, topItems });
});

// Health check
app.get('/', (req, res) => res.json({ status: 'Abrista API running' }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Abrista API running on port ${PORT}`));
