'use strict';
require('dotenv').config();

module.exports = {
  port:        parseInt(process.env.PORT || '3001'),
  nodeEnv:     process.env.NODE_ENV || 'development',
  adminSecret: process.env.ADMIN_SECRET || '',
  publicUrl:   process.env.PUBLIC_URL || 'http://localhost:3001',

  ai: {
    anthropicKey: process.env.ANTHROPIC_API_KEY || '',
    model:        'claude-sonnet-4-5',
  },

  meta: {
    appId:       process.env.META_APP_ID || '',
    appSecret:   process.env.META_APP_SECRET || '',
    redirectUri: process.env.META_REDIRECT_URI || '',
    apiVersion:  'v21.0',
  },

  google: {
    clientId:         process.env.GOOGLE_CLIENT_ID || '',
    clientSecret:     process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri:      process.env.GOOGLE_REDIRECT_URI || '',
    developerToken:   process.env.GOOGLE_DEVELOPER_TOKEN || '',
    managerAccountId: process.env.GOOGLE_MANAGER_ACCOUNT_ID || '',
  },

  sheets: {
    gasUrl:          process.env.GAS_URL || '',
    spreadsheetId:   process.env.GOOGLE_SHEETS_SPREADSHEET_ID || '',
  },

  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN || '',
    chatId:   process.env.TELEGRAM_CHAT_ID || '',
  },
};
