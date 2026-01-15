// Simple Node.js backend for Baba Yaga push notifications
// Deploy to: Render.com, Railway.app, or Heroku (all have free tiers)

const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const webpush = require('web-push');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(bodyParser.json());

// File-based database (replace with real DB for production)
const SUBSCRIPTIONS_FILE = path.join(__dirname, 'subscriptions.json');
const VAPID_FILE = path.join(__dirname, '.vapid.json');

// Load or generate VAPID keys
let vapidKeys = loadVapidKeys();

function loadVapidKeys() {
  if (fs.existsSync(VAPID_FILE)) {
    return JSON.parse(fs.readFileSync(VAPID_FILE, 'utf-8'));
  }

  // Generate new keys (do this ONCE and save)
  const keys = webpush.generateVAPIDKeys();
  fs.writeFileSync(VAPID_FILE, JSON.stringify(keys, null, 2));
  
  console.log('\n🔐 VAPID Keys generated! Add to your frontend:');
  console.log('Public Key:', keys.publicKey);
  console.log('\n');
  
  return keys;
}

// Set VAPID details for web-push
webpush.setVapidDetails(
  'mailto:your-email@example.com',
  vapidKeys.publicKey,
  vapidKeys.privateKey
);

// Load subscriptions
function loadSubscriptions() {
  if (fs.existsSync(SUBSCRIPTIONS_FILE)) {
    return JSON.parse(fs.readFileSync(SUBSCRIPTIONS_FILE, 'utf-8'));
  }
  return [];
}

// Save subscriptions
function saveSubscriptions(subscriptions) {
  fs.writeFileSync(SUBSCRIPTIONS_FILE, JSON.stringify(subscriptions, null, 2));
}

// Routes

// Get VAPID public key (for frontend setup)
app.get('/api/vapid-key', (req, res) => {
  res.json({ publicKey: vapidKeys.publicKey });
});

// Subscribe endpoint
app.post('/api/subscribe', (req, res) => {
  const { subscription, userAgent, timestamp } = req.body;

  if (!subscription || !subscription.endpoint) {
    return res.status(400).json({ error: 'Invalid subscription' });
  }

  try {
    let subscriptions = loadSubscriptions();
    
    // Avoid duplicates
    const exists = subscriptions.some(sub => sub.endpoint === subscription.endpoint);
    if (!exists) {
      subscriptions.push({
        ...subscription,
        userAgent,
        subscribedAt: timestamp,
        active: true
      });
      saveSubscriptions(subscriptions);
    }

    console.log(`✅ New subscriber (total: ${subscriptions.length})`);
    res.json({ 
      success: true, 
      message: 'Subscribed successfully',
      totalSubscribers: subscriptions.length 
    });
  } catch (error) {
    console.error('Subscribe error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Unsubscribe endpoint
app.post('/api/unsubscribe', (req, res) => {
  const { endpoint } = req.body;

  try {
    let subscriptions = loadSubscriptions();
    subscriptions = subscriptions.filter(sub => sub.endpoint !== endpoint);
    saveSubscriptions(subscriptions);

    console.log(`❌ User unsubscribed (total: ${subscriptions.length})`);
    res.json({ success: true, message: 'Unsubscribed successfully' });
  } catch (error) {
    console.error('Unsubscribe error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Send notification to all users
app.post('/api/notify-all', async (req, res) => {
  const { title, body, icon, tag } = req.body;
  const authToken = req.headers['authorization'];

  // Simple auth (replace with proper auth in production)
  if (authToken !== `Bearer ${process.env.ADMIN_TOKEN || 'secret123'}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const subscriptions = loadSubscriptions().filter(sub => sub.active);
    
    if (subscriptions.length === 0) {
      return res.json({ 
        success: true, 
        sent: 0, 
        message: 'No active subscribers' 
      });
    }

    const payload = JSON.stringify({
      title: title || 'Baba Yaga',
      body: body || 'New update available!',
      icon: icon || 'https://i.postimg.cc/Cnw9cqzf/BABA-YAGA-JERSEY-HUB-logo.png',
      tag: tag || 'baba-yaga',
      timestamp: Date.now()
    });

    let sent = 0;
    let failed = 0;

    for (const subscription of subscriptions) {
      try {
        await webpush.sendNotification(subscription, payload);
        sent++;
      } catch (error) {
        // Remove invalid subscriptions
        if (error.statusCode === 410) {
          subscriptions.splice(subscriptions.indexOf(subscription), 1);
        }
        failed++;
      }
    }

    if (failed > 0) {
      saveSubscriptions(subscriptions);
    }

    console.log(`📤 Notifications sent: ${sent}, Failed: ${failed}`);
    res.json({ 
      success: true, 
      sent, 
      failed,
      totalSubscribers: subscriptions.length
    });
  } catch (error) {
    console.error('Notify error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get subscriber count
app.get('/api/subscribers/count', (req, res) => {
  const authToken = req.headers['authorization'];
  if (authToken !== `Bearer ${process.env.ADMIN_TOKEN || 'secret123'}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const subscriptions = loadSubscriptions();
  res.json({ 
    total: subscriptions.length,
    active: subscriptions.filter(s => s.active).length
  });
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Start server
app.listen(PORT, () => {
  console.log(`\n🚀 Baba Yaga Push Service running on port ${PORT}`);
  console.log(`📝 Endpoints:`);
  console.log(`  GET  /health`);
  console.log(`  GET  /api/vapid-key`);
  console.log(`  POST /api/subscribe`);
  console.log(`  POST /api/unsubscribe`);
  console.log(`  GET  /api/subscribers/count (auth required)`);
  console.log(`  POST /api/notify-all (auth required)`);
  console.log(`\n`);
});

module.exports = app;
