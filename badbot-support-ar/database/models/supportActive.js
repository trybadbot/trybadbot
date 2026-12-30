const db = require('../db');

class SupportActive {
  static async create({ roleId, supportId, reason }) {
    const [record] = await db('support_active')
      .insert({
        role_id: roleId,
        support_id: supportId,
        reason,
        created_at: new Date()
      })
      .returning('*');
    
    // Map created_at to timestamp for backward compatibility
    if (record) {
      record.timestamp = record.created_at;
    }
    return record;
  }

  static async findAll(filters = {}) {
    let query = db('support_active')
      .select(
        '*',
        'created_at as timestamp'  // Alias for backward compatibility
      );
    
    if (filters.roleId) {
      query = query.where('role_id', filters.roleId);
    }
    
    if (filters.supportId) {
      query = query.where('support_id', filters.supportId);
    }
    
    if (filters.startTime && filters.endTime) {
      query = query.whereBetween('created_at', [filters.startTime, filters.endTime]);
    }
    
    return query.orderBy('created_at', 'desc');
  }

  static async findOne(filters) {
    const records = await this.findAll(filters);
    return records[0] || null;
  }

  static async findById(id) {
    const [record] = await db('support_active')
      .where('id', id)
      .select('*', 'created_at as timestamp');
    return record || null;
  }

  static async update(id, data) {
    const updateData = {};
    
    if (data.roleId) updateData.role_id = data.roleId;
    if (data.supportId) updateData.support_id = data.supportId;
    if (data.reason) updateData.reason = data.reason;
    
    const [record] = await db('support_active')
      .where('id', id)
      .update(updateData)
      .returning('*');
    return record;
  }

  static async delete(id) {
    const deleted = await db('support_active')
      .where('id', id)
      .del();
    return deleted > 0;
  }

  static async deleteMany(filters = {}) {
    let query = db('support_active');
    
    if (filters.roleId) {
      query = query.where('role_id', filters.roleId);
    }
    
    if (filters.supportId) {
      query = query.where('support_id', filters.supportId);
    }
    
    if (filters.startTime && filters.endTime) {
      query = query.whereBetween('created_at', [filters.startTime, filters.endTime]);
    }
    
    return query.del();
  }

  static async count(filters = {}) {
    let query = db('support_active');
    
    if (filters.roleId) {
      query = query.where('role_id', filters.roleId);
    }
    
    if (filters.supportId) {
      query = query.where('support_id', filters.supportId);
    }
    
    if (filters.startTime && filters.endTime) {
      query = query.whereBetween('created_at', [filters.startTime, filters.endTime]);
    }
    
    const [result] = await query.count('* as count');
    return parseInt(result.count);
  }

  static async groupByReason(filters = {}) {
    let query = db('support_active')
      .select('reason')
      .count('* as count')
      .groupBy('reason');
    
    if (filters.roleId) {
      query = query.where('role_id', filters.roleId);
    }
    
    if (filters.supportId) {
      query = query.where('support_id', filters.supportId);
    }
    
    if (filters.startTime && filters.endTime) {
      query = query.whereBetween('created_at', [filters.startTime, filters.endTime]);
    }
    
    return query.orderBy('count', 'desc');
  }
}

module.exports = SupportActive;