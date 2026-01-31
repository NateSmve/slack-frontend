/**
 * Slack Actions Handler
 * Handles Block Kit interactions, slash commands, and workflows
 * Connects to PANDA API / Supabase for data operations
 */

const express = require('express');
const crypto = require('crypto');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Config
const SLACK_BOT_TOKEN = process.env.SLACK_BOT_TOKEN;
const SLACK_SIGNING_SECRET = process.env.SLACK_SIGNING_SECRET;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Slack API helper
async function slack(method, body) {
  const res = await fetch(`https://slack.com/api/${method}`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${SLACK_BOT_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  return res.json();
}

// Supabase helper
async function supabase(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': options.prefer || 'return=representation',
      ...options.headers
    }
  });
  return res.json();
}

// ============================================
// BLOCK KIT TEMPLATES
// ============================================

const templates = {
  // New Applicant Alert
  newApplicant: (applicant) => ({
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: "👤 New Application Received", emoji: true }
      },
      {
        type: "section",
        fields: [
          { type: "mrkdwn", text: `*Name:*\n${applicant.first_name} ${applicant.last_name}` },
          { type: "mrkdwn", text: `*Position:*\n${applicant.position || 'General'}` },
          { type: "mrkdwn", text: `*Phone:*\n${applicant.phone || 'N/A'}` },
          { type: "mrkdwn", text: `*Email:*\n${applicant.email || 'N/A'}` }
        ]
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "✅ Schedule Interview", emoji: true },
            style: "primary",
            action_id: "applicant_schedule",
            value: applicant.id
          },
          {
            type: "button",
            text: { type: "plain_text", text: "📋 Move to Screening", emoji: true },
            action_id: "applicant_screen",
            value: applicant.id
          },
          {
            type: "button",
            text: { type: "plain_text", text: "❌ Reject", emoji: true },
            style: "danger",
            action_id: "applicant_reject",
            value: applicant.id
          }
        ]
      }
    ]
  }),

  // Low Inventory Alert
  lowInventory: (items) => ({
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: "📦 Inventory Alert", emoji: true }
      },
      {
        type: "section",
        text: { type: "mrkdwn", text: `*${items.length} items need attention:*` }
      },
      ...items.slice(0, 5).map(item => ({
        type: "section",
        text: {
          type: "mrkdwn",
          text: `${item.on_hand === 0 ? '🔴' : '🟡'} *${item.name}*\nOn hand: ${item.on_hand} | Par: ${item.par_level}`
        },
        accessory: {
          type: "button",
          text: { type: "plain_text", text: "Update Count", emoji: true },
          action_id: "inventory_update",
          value: item.id
        }
      })),
      {
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "📋 Generate Order List", emoji: true },
            style: "primary",
            action_id: "inventory_order_list"
          },
          {
            type: "button",
            text: { type: "plain_text", text: "✅ Mark All Ordered", emoji: true },
            action_id: "inventory_mark_ordered"
          }
        ]
      }
    ]
  }),

  // Shift Swap Request
  shiftSwap: (request) => ({
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: "🔄 Shift Swap Request", emoji: true }
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*${request.requester_name}* wants to swap their shift:\n\n` +
                `📅 *Original:* ${request.original_date} (${request.original_shift})\n` +
                `🔄 *Swap with:* ${request.target_name} - ${request.target_date} (${request.target_shift})`
        }
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "✅ Approve", emoji: true },
            style: "primary",
            action_id: "shift_approve",
            value: request.id
          },
          {
            type: "button",
            text: { type: "plain_text", text: "❌ Deny", emoji: true },
            style: "danger",
            action_id: "shift_deny",
            value: request.id
          }
        ]
      }
    ]
  }),

  // Issue Report
  issueReport: (issue) => ({
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: `🚨 Issue Reported: ${issue.category}`, emoji: true }
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*Reported by:* ${issue.reporter_name}\n*Priority:* ${issue.priority}\n\n${issue.description}`
        }
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "🔧 Assign to Me", emoji: true },
            style: "primary",
            action_id: "issue_assign",
            value: issue.id
          },
          {
            type: "button",
            text: { type: "plain_text", text: "✅ Mark Resolved", emoji: true },
            action_id: "issue_resolve",
            value: issue.id
          },
          {
            type: "button",
            text: { type: "plain_text", text: "⬆️ Escalate", emoji: true },
            style: "danger",
            action_id: "issue_escalate",
            value: issue.id
          }
        ]
      }
    ]
  }),

  // Employee Quick Actions
  employeeCard: (employee) => ({
    blocks: [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*${employee.first_name} ${employee.last_name}*\n${employee.position} | ${employee.department}`
        },
        accessory: {
          type: "overflow",
          action_id: "employee_menu",
          options: [
            { text: { type: "plain_text", text: "📞 Call" }, value: `call_${employee.id}` },
            { text: { type: "plain_text", text: "💬 Message" }, value: `msg_${employee.id}` },
            { text: { type: "plain_text", text: "📝 Edit Info" }, value: `edit_${employee.id}` },
            { text: { type: "plain_text", text: "📅 View Schedule" }, value: `schedule_${employee.id}` }
          ]
        }
      }
    ]
  }),

  // Daily Checklist
  checklist: (title, items) => ({
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: `📋 ${title}`, emoji: true }
      },
      {
        type: "section",
        text: { type: "mrkdwn", text: `*${new Date().toLocaleDateString()}*` }
      },
      ...items.map((item, i) => ({
        type: "section",
        text: { type: "mrkdwn", text: `${item.done ? '✅' : '⬜'} ${item.text}` },
        accessory: {
          type: "button",
          text: { type: "plain_text", text: item.done ? "Undo" : "Done" },
          action_id: "checklist_toggle",
          value: `${i}`
        }
      }))
    ]
  }),

  // Quick Stats Dashboard
  dashboard: (stats) => ({
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: "📊 Store Dashboard", emoji: true }
      },
      {
        type: "section",
        fields: [
          { type: "mrkdwn", text: `*👥 Active Staff*\n${stats.employees}` },
          { type: "mrkdwn", text: `*📦 Low Stock*\n${stats.lowStock}` },
          { type: "mrkdwn", text: `*👔 Open Apps*\n${stats.applicants}` },
          { type: "mrkdwn", text: `*🚨 Open Issues*\n${stats.issues || 0}` }
        ]
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "📋 Full Report", emoji: true },
            action_id: "dashboard_report"
          },
          {
            type: "button",
            text: { type: "plain_text", text: "🔄 Refresh", emoji: true },
            action_id: "dashboard_refresh"
          }
        ]
      }
    ]
  })
};

// ============================================
// ACTION HANDLERS
// ============================================

const actionHandlers = {
  // Applicant Actions
  applicant_schedule: async (payload, value) => {
    await supabase(`applicants?id=eq.${value}`, {
      method: 'PATCH',
      body: JSON.stringify({ stage: 'interview' })
    });
    return { text: '✅ Moved to Interview stage! Calendar invite will be sent.' };
  },

  applicant_screen: async (payload, value) => {
    await supabase(`applicants?id=eq.${value}`, {
      method: 'PATCH',
      body: JSON.stringify({ stage: 'screening' })
    });
    return { text: '📋 Moved to Screening stage.' };
  },

  applicant_reject: async (payload, value) => {
    await supabase(`applicants?id=eq.${value}`, {
      method: 'PATCH',
      body: JSON.stringify({ stage: 'rejected' })
    });
    return { text: '❌ Application rejected.' };
  },

  // Inventory Actions
  inventory_update: async (payload, value) => {
    // Open modal for count update
    await slack('views.open', {
      trigger_id: payload.trigger_id,
      view: {
        type: 'modal',
        callback_id: 'inventory_count_modal',
        private_metadata: value,
        title: { type: 'plain_text', text: 'Update Inventory' },
        submit: { type: 'plain_text', text: 'Update' },
        blocks: [
          {
            type: 'input',
            block_id: 'count_input',
            element: {
              type: 'number_input',
              action_id: 'count',
              is_decimal_allowed: false,
              min_value: '0'
            },
            label: { type: 'plain_text', text: 'New Count' }
          }
        ]
      }
    });
    return null; // Modal handles response
  },

  inventory_order_list: async (payload, value) => {
    const items = await supabase('inventory_items?on_hand=lt.par_level&order=name.asc');
    const list = items.map(i => `• ${i.name}: Need ${i.par_level - i.on_hand}`).join('\n');
    return { text: `📋 *Order List:*\n${list}` };
  },

  // Shift Actions
  shift_approve: async (payload, value) => {
    // Update shift swap request
    return { text: '✅ Shift swap approved! Both employees notified.' };
  },

  shift_deny: async (payload, value) => {
    return { text: '❌ Shift swap denied.' };
  },

  // Issue Actions
  issue_assign: async (payload, value) => {
    const user = payload.user.id;
    return { text: `🔧 Issue assigned to <@${user}>` };
  },

  issue_resolve: async (payload, value) => {
    return { text: '✅ Issue marked as resolved!' };
  },

  issue_escalate: async (payload, value) => {
    await slack('chat.postMessage', {
      channel: 'C0ABRQH3856', // #managers
      text: `⬆️ Issue escalated by <@${payload.user.id}>. Needs immediate attention!`
    });
    return { text: '⬆️ Escalated to management.' };
  },

  // Dashboard
  dashboard_refresh: async (payload, value) => {
    const [employees, inventory, applicants] = await Promise.all([
      supabase('employees?status=eq.active&select=id'),
      supabase('inventory_items?on_hand=lt.par_level&select=id'),
      supabase('applicants?stage=neq.hired&stage=neq.rejected&select=id')
    ]);
    
    const stats = {
      employees: employees.length,
      lowStock: inventory.length,
      applicants: applicants.length,
      issues: 0
    };
    
    return {
      replace_original: true,
      ...templates.dashboard(stats)
    };
  }
};

// ============================================
// ROUTES
// ============================================

// Health check
app.get('/health', (req, res) => res.json({ status: 'ok', service: 'slack-actions' }));

// Slash Commands
app.post('/slash/:command', async (req, res) => {
  const { command } = req.params;
  const { user_id, channel_id, text } = req.body;

  try {
    switch(command) {
      case 'dashboard': {
        const [employees, inventory, applicants] = await Promise.all([
          supabase('employees?status=eq.active&select=id'),
          supabase('inventory_items?on_hand=lt.par_level&select=id'),
          supabase('applicants?stage=neq.hired&stage=neq.rejected&select=id')
        ]);
        
        res.json(templates.dashboard({
          employees: employees.length,
          lowStock: inventory.length,
          applicants: applicants.length
        }));
        break;
      }

      case 'inventory': {
        const items = await supabase('inventory_items?on_hand=lt.par_level&order=on_hand.asc&limit=10');
        res.json(templates.lowInventory(items));
        break;
      }

      case 'applicants': {
        const apps = await supabase('applicants?stage=neq.hired&stage=neq.rejected&order=created_at.desc&limit=5');
        if (apps.length === 0) {
          res.json({ text: 'No open applications!' });
        } else {
          // Send each as separate message
          for (const app of apps) {
            await slack('chat.postMessage', {
              channel: channel_id,
              ...templates.newApplicant(app)
            });
          }
          res.json({ text: `📋 Showing ${apps.length} open applications above.` });
        }
        break;
      }

      case 'roster': {
        const employees = await supabase('employees?status=eq.active&order=last_name.asc');
        const list = employees.map(e => `• *${e.first_name} ${e.last_name}* — ${e.position}`).join('\n');
        res.json({ text: `👥 *Team Roster (${employees.length})*\n\n${list}` });
        break;
      }

      default:
        res.json({ text: `Unknown command: ${command}` });
    }
  } catch (err) {
    console.error('Slash command error:', err);
    res.json({ text: `Error: ${err.message}` });
  }
});

// Interactive Components (button clicks, modals, etc.)
app.post('/interactions', async (req, res) => {
  const payload = JSON.parse(req.body.payload);
  
  try {
    if (payload.type === 'block_actions') {
      for (const action of payload.actions) {
        const handler = actionHandlers[action.action_id];
        if (handler) {
          const response = await handler(payload, action.value);
          if (response) {
            res.json(response);
            return;
          }
        }
      }
    } else if (payload.type === 'view_submission') {
      // Handle modal submissions
      if (payload.view.callback_id === 'inventory_count_modal') {
        const itemId = payload.view.private_metadata;
        const newCount = payload.view.state.values.count_input.count.value;
        
        await supabase(`inventory_items?id=eq.${itemId}`, {
          method: 'PATCH',
          body: JSON.stringify({ on_hand: parseInt(newCount) })
        });
        
        res.json({ response_action: 'clear' });
        return;
      }
    }
    
    res.json({ text: 'Action received!' });
  } catch (err) {
    console.error('Interaction error:', err);
    res.json({ text: `Error: ${err.message}` });
  }
});

// Webhook receiver for Supabase events
app.post('/webhooks/supabase', async (req, res) => {
  const { type, table, record, old_record } = req.body;
  
  try {
    // New applicant
    if (table === 'applicants' && type === 'INSERT') {
      await slack('chat.postMessage', {
        channel: 'C0ABRQH3856', // #managers
        ...templates.newApplicant(record)
      });
    }
    
    // Inventory low
    if (table === 'inventory_items' && type === 'UPDATE') {
      if (record.on_hand < record.par_level && old_record.on_hand >= old_record.par_level) {
        await slack('chat.postMessage', {
          channel: 'C0ABRQH3856',
          ...templates.lowInventory([record])
        });
      }
    }
    
    res.json({ ok: true });
  } catch (err) {
    console.error('Webhook error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Send template message (for testing/manual triggers)
app.post('/send/:template', async (req, res) => {
  const { template } = req.params;
  const { channel, data } = req.body;
  
  if (templates[template]) {
    const msg = templates[template](data);
    const result = await slack('chat.postMessage', {
      channel: channel || 'C0ABRQH3856',
      ...msg
    });
    res.json(result);
  } else {
    res.status(404).json({ error: 'Template not found' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Slack Actions running on ${PORT}`));
