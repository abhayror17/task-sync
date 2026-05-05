const express = require('express');
const router = express.Router();
const { db } = require('../db');
const { authenticate } = require('../middleware/auth');

// GET /api/dashboard - main dashboard stats
router.get('/', authenticate, async (req, res) => {
  try {
    const userId = req.user.id;
    const isAdmin = req.user.role === 'admin';

    let projectFilter = isAdmin ? '' : `AND pm.user_id = '${userId}'`;
    let taskFilter = isAdmin ? '' : `AND (t.assignee_id = '${userId}' OR t.creator_id = '${userId}')`;

    // Project stats
    const projectStats = await db.execute({
      sql: isAdmin
        ? `SELECT status, COUNT(*) as count FROM projects GROUP BY status`
        : `SELECT p.status, COUNT(*) as count FROM projects p 
           JOIN project_members pm ON p.id = pm.project_id 
           WHERE pm.user_id = ? GROUP BY p.status`,
      args: isAdmin ? [] : [userId]
    });

    // Task stats
    const taskStats = await db.execute({
      sql: isAdmin
        ? `SELECT status, COUNT(*) as count FROM tasks GROUP BY status`
        : `SELECT status, COUNT(*) as count FROM tasks 
           WHERE assignee_id = ? OR creator_id = ? GROUP BY status`,
      args: isAdmin ? [] : [userId, userId]
    });

    // Overdue tasks
    const overdueTasks = await db.execute({
      sql: isAdmin
        ? `SELECT t.*, p.name as project_name, u.name as assignee_name
           FROM tasks t 
           JOIN projects p ON t.project_id = p.id
           LEFT JOIN users u ON t.assignee_id = u.id
           WHERE t.due_date < datetime('now') AND t.status != 'done'
           ORDER BY t.due_date ASC LIMIT 10`
        : `SELECT t.*, p.name as project_name, u.name as assignee_name
           FROM tasks t 
           JOIN projects p ON t.project_id = p.id
           LEFT JOIN users u ON t.assignee_id = u.id
           WHERE t.due_date < datetime('now') AND t.status != 'done'
           AND (t.assignee_id = ? OR t.creator_id = ?)
           ORDER BY t.due_date ASC LIMIT 10`,
      args: isAdmin ? [] : [userId, userId]
    });

    // Recent tasks
    const recentTasks = await db.execute({
      sql: isAdmin
        ? `SELECT t.*, p.name as project_name, u.name as assignee_name
           FROM tasks t 
           JOIN projects p ON t.project_id = p.id
           LEFT JOIN users u ON t.assignee_id = u.id
           ORDER BY t.updated_at DESC LIMIT 8`
        : `SELECT t.*, p.name as project_name, u.name as assignee_name
           FROM tasks t 
           JOIN projects p ON t.project_id = p.id
           LEFT JOIN users u ON t.assignee_id = u.id
           WHERE t.assignee_id = ? OR t.creator_id = ?
           ORDER BY t.updated_at DESC LIMIT 8`,
      args: isAdmin ? [] : [userId, userId]
    });

    // My assigned tasks
    const myTasks = await db.execute({
      sql: `SELECT t.*, p.name as project_name 
            FROM tasks t JOIN projects p ON t.project_id = p.id
            WHERE t.assignee_id = ? AND t.status != 'done'
            ORDER BY t.due_date ASC LIMIT 5`,
      args: [userId]
    });

    // Priority breakdown
    const priorityStats = await db.execute({
      sql: isAdmin
        ? `SELECT priority, COUNT(*) as count FROM tasks WHERE status != 'done' GROUP BY priority`
        : `SELECT priority, COUNT(*) as count FROM tasks 
           WHERE status != 'done' AND (assignee_id = ? OR creator_id = ?) GROUP BY priority`,
      args: isAdmin ? [] : [userId, userId]
    });

    // Team activity (admin only)
    let teamStats = [];
    if (isAdmin) {
      const team = await db.execute({
        sql: `SELECT u.name, u.email, u.role,
              COUNT(t.id) as total_tasks,
              SUM(CASE WHEN t.status = 'done' THEN 1 ELSE 0 END) as done_tasks
              FROM users u
              LEFT JOIN tasks t ON u.id = t.assignee_id
              GROUP BY u.id ORDER BY total_tasks DESC LIMIT 10`,
        args: []
      });
      teamStats = team.rows;
    }

    res.json({
      projectStats: projectStats.rows,
      taskStats: taskStats.rows,
      overdueTasks: overdueTasks.rows,
      recentTasks: recentTasks.rows,
      myTasks: myTasks.rows,
      priorityStats: priorityStats.rows,
      teamStats
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/dashboard/users (admin only)
router.get('/users', authenticate, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  try {
    const result = await db.execute({
      sql: `SELECT id, name, email, role, created_at FROM users ORDER BY created_at DESC`,
      args: []
    });
    res.json({ users: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
