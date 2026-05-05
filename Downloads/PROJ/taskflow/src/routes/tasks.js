const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { body, validationResult } = require('express-validator');
const { db } = require('../db');
const { authenticate, requireProjectAccess } = require('../middleware/auth');

// GET /api/projects/:projectId/tasks
router.get('/:projectId/tasks', authenticate, requireProjectAccess, async (req, res) => {
  try {
    const { status, priority, assignee_id } = req.query;
    let sql = `SELECT t.*, 
               u.name as assignee_name, u.email as assignee_email,
               c.name as creator_name
               FROM tasks t
               LEFT JOIN users u ON t.assignee_id = u.id
               LEFT JOIN users c ON t.creator_id = c.id
               WHERE t.project_id = ?`;
    const args = [req.params.projectId];

    if (status) { sql += ' AND t.status = ?'; args.push(status); }
    if (priority) { sql += ' AND t.priority = ?'; args.push(priority); }
    if (assignee_id) { sql += ' AND t.assignee_id = ?'; args.push(assignee_id); }

    sql += ' ORDER BY t.created_at DESC';

    const result = await db.execute({ sql, args });
    res.json({ tasks: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/projects/:projectId/tasks
router.post('/:projectId/tasks', authenticate, requireProjectAccess, [
  body('title').trim().isLength({ min: 2, max: 200 }),
  body('description').optional().trim().isLength({ max: 2000 }),
  body('status').optional().isIn(['todo', 'in_progress', 'review', 'done']),
  body('priority').optional().isIn(['low', 'medium', 'high', 'critical']),
  body('assignee_id').optional().isString(),
  body('due_date').optional().isISO8601(),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { title, description, status = 'todo', priority = 'medium', assignee_id, due_date } = req.body;
  const taskId = uuidv4();

  try {
    if (assignee_id) {
      const member = await db.execute({
        sql: 'SELECT id FROM project_members WHERE project_id = ? AND user_id = ?',
        args: [req.params.projectId, assignee_id]
      });
      if (!member.rows.length && req.user.role !== 'admin') {
        return res.status(400).json({ error: 'Assignee must be a project member' });
      }
    }

    await db.execute({
      sql: `INSERT INTO tasks (id, title, description, status, priority, project_id, assignee_id, creator_id, due_date)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [taskId, title, description || null, status, priority, req.params.projectId, assignee_id || null, req.user.id, due_date || null]
    });

    const task = await db.execute({
      sql: `SELECT t.*, u.name as assignee_name, c.name as creator_name
            FROM tasks t
            LEFT JOIN users u ON t.assignee_id = u.id
            LEFT JOIN users c ON t.creator_id = c.id
            WHERE t.id = ?`,
      args: [taskId]
    });

    res.status(201).json({ task: task.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// PUT /api/projects/:projectId/tasks/:taskId
router.put('/:projectId/tasks/:taskId', authenticate, requireProjectAccess, [
  body('title').optional().trim().isLength({ min: 2, max: 200 }),
  body('status').optional().isIn(['todo', 'in_progress', 'review', 'done']),
  body('priority').optional().isIn(['low', 'medium', 'high', 'critical']),
  body('due_date').optional().isISO8601(),
], async (req, res) => {
  try {
    const taskResult = await db.execute({
      sql: 'SELECT * FROM tasks WHERE id = ? AND project_id = ?',
      args: [req.params.taskId, req.params.projectId]
    });
    if (!taskResult.rows.length) return res.status(404).json({ error: 'Task not found' });

    const task = taskResult.rows[0];
    const canEdit = req.user.role === 'admin' || req.projectRole === 'admin' ||
                    task.creator_id === req.user.id || task.assignee_id === req.user.id;

    if (!canEdit) return res.status(403).json({ error: 'Not authorized to edit this task' });

    const { title, description, status, priority, assignee_id, due_date } = req.body;
    const updates = [];
    const args = [];

    if (title) { updates.push('title = ?'); args.push(title); }
    if (description !== undefined) { updates.push('description = ?'); args.push(description); }
    if (status) { updates.push('status = ?'); args.push(status); }
    if (priority) { updates.push('priority = ?'); args.push(priority); }
    if (assignee_id !== undefined) { updates.push('assignee_id = ?'); args.push(assignee_id || null); }
    if (due_date !== undefined) { updates.push('due_date = ?'); args.push(due_date || null); }
    updates.push("updated_at = datetime('now')");

    args.push(req.params.taskId);

    await db.execute({ sql: `UPDATE tasks SET ${updates.join(', ')} WHERE id = ?`, args });

    const updated = await db.execute({
      sql: `SELECT t.*, u.name as assignee_name, c.name as creator_name
            FROM tasks t LEFT JOIN users u ON t.assignee_id = u.id
            LEFT JOIN users c ON t.creator_id = c.id WHERE t.id = ?`,
      args: [req.params.taskId]
    });

    res.json({ task: updated.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// DELETE /api/projects/:projectId/tasks/:taskId
router.delete('/:projectId/tasks/:taskId', authenticate, requireProjectAccess, async (req, res) => {
  try {
    const taskResult = await db.execute({
      sql: 'SELECT * FROM tasks WHERE id = ? AND project_id = ?',
      args: [req.params.taskId, req.params.projectId]
    });
    if (!taskResult.rows.length) return res.status(404).json({ error: 'Task not found' });

    const task = taskResult.rows[0];
    const canDelete = req.user.role === 'admin' || req.projectRole === 'admin' || task.creator_id === req.user.id;
    if (!canDelete) return res.status(403).json({ error: 'Not authorized' });

    await db.execute({ sql: 'DELETE FROM tasks WHERE id = ?', args: [req.params.taskId] });
    res.json({ message: 'Task deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/projects/:projectId/tasks/:taskId/comments
router.post('/:projectId/tasks/:taskId/comments', authenticate, requireProjectAccess, [
  body('content').trim().isLength({ min: 1, max: 1000 }),
], async (req, res) => {
  const { content } = req.body;
  const commentId = uuidv4();
  try {
    await db.execute({
      sql: 'INSERT INTO task_comments (id, task_id, user_id, content) VALUES (?, ?, ?, ?)',
      args: [commentId, req.params.taskId, req.user.id, content]
    });
    const comment = await db.execute({
      sql: `SELECT tc.*, u.name as user_name FROM task_comments tc JOIN users u ON tc.user_id = u.id WHERE tc.id = ?`,
      args: [commentId]
    });
    res.status(201).json({ comment: comment.rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/projects/:projectId/tasks/:taskId/comments
router.get('/:projectId/tasks/:taskId/comments', authenticate, requireProjectAccess, async (req, res) => {
  try {
    const result = await db.execute({
      sql: `SELECT tc.*, u.name as user_name FROM task_comments tc JOIN users u ON tc.user_id = u.id 
            WHERE tc.task_id = ? ORDER BY tc.created_at ASC`,
      args: [req.params.taskId]
    });
    res.json({ comments: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
