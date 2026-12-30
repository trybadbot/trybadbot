const mongoose = require('mongoose');

const staffSchema = new mongoose.Schema({
    userId: { type: String, required: true, unique: true },
    roles: { type: [String], default: [] }, // Array of Role IDs managed primarily via this bot
    adminAccess: { type: Boolean, default: false }, // "Admin Commands" access for Auto-Role
    language: { type: [String], default: ["international"] }, // ar, en, tr, es, pt, ku, fr, international
    addedAt: { type: Date, default: Date.now },
    updatedBy: { type: String } // User ID of who last modified this entry
});

module.exports = mongoose.model('Staff', staffSchema);
