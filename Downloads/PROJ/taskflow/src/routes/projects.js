const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { body, validationResult } = require('express-validator');
const { db } = require('../db');
const { authenticate, requireProjectAccess } = require('../middleware/auth');

// GET /api/projects - list projects for current user
router.get('/', authenticate, async (req, res) => {
  try {
    let result;
    if (req.user.role === 'admin') {
      result = await db.execute({
        sql: `SELECT p.*, u.name as owner_name,
              (SELECT COUNT(*) FROM tasks WHERE project_id = p.id) as task_count,
              (SELECT COUNT(*) FROM project_members WHERE project_id = p.id) as member_count
              FROM projects p JOIN users u ON p.owner_id = u.id
              ORDER BY p.created_at DESC`,
        args: []
      });
    } else {
      result = await db.execute({
        sql: `SELECT p.*, u.name as owner_name, pm.role as my_role,
              (SELECT COUNT(*) FROM tasks WHERE project_id = p.id) as task_count,
              (SELECT COUNT(*) FROM project_members WHERE project_id = p.id) as member_count
              FROM projects p 
              JOIN users u ON p.owner_id = u.id
              JOIN project_members pm ON p.id = pm.project_id AND pm.user_id = ?
              ORDER BY p.created_at DESC`,
        args: [req.user.id]
      });
    }
    res.json({ projects: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/projects - create project
router.post('/', authenticate, [
  body('name').trim().isLength({ min: 2, max: 100 }),
  body('description').optional().trim().isLength({ max: 500 }),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { name, description } = req.body;
  const projectId = uuidv4();

  try {
    await db.executeMultiple(`
      INSERT INTO projects (id, name, description, owner_id) VALUES ('${projectId}', '${name.replace(/'/g,"''")}', '${(description||'').replace(/'/g,"''")}', '${req.user.id}');
      INSERT INTO project_members (id, project_id, user_id, role) VALUES ('${uuidv4()}', '${projectId}', '${req.user.id}', 'admin');
    `);

    const proj = await db.execute({
      sql: 'SELECT * FROM projects WHERE id = ?',
      args: [projectId]
    });

    res.status(201).json({ project: proj.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/projects/:projectId
router.get('/:projectId', authenticate, requireProjectAccess, async (req, res) => {
  try {
    const members = await db.execute({
      sql: `SELECT u.id, u.name, u.email, pm.role, pm.joined_at 
            FROM project_members pm JOIN users u ON pm.user_id = u.id 
            WHERE pm.project_id = ?`,
      args: [req.params.projectId]
    });

    res.json({ project: req.project, members: members.rows });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// PUT /api/projects/:projectId
router.put('/:projectId', authenticate, requireProjectAccess, [
  body('name').optional().trim().isLength({ min: 2, max: 100 }),
  body('status').optional().isIn(['active', 'completed', 'archived']),
], async (req, res) => {
  if (req.user.role !== 'admin' && req.projectRole !== 'admin') {
    return res.status(403).json({ error: 'Project admin access required' });
  }

  const { name, description, status } = req.body;
  const updates = [];
  const args = [];

  if (name) { updates.push('name = ?'); args.push(name); }
  if (description !== undefined) { updates.push('description = ?'); args.push(description); }
  if (status) { updates.push('status = ?'); args.push(status); }
  updates.push("updated_at = datetime('now')");

  if (updates.length === 1) return res.status(400).json({ error: 'No fields to update' });
  args.push(req.params.projectId);

  try {
    await db.execute({
      sql: `UPDATE projects SET ${updates.join(', ')} WHERE id = ?`,
      args
    });
    const proj = await db.execute({ sql: 'SELECT * FROM projects WHERE id = ?', args: [req.params.projectId] });
    res.json({ project: proj.rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// DELETE /api/projects/:projectId
router.delete('/:projectId', authenticate, requireProjectAccess, async (req, res) => {
  if (req.user.role !== 'admin' && req.project.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'Only project owner or admin can delete' });
  }
  try {
    await db.execute({ sql: 'DELETE FROM projects WHERE id = ?', args: [req.params.projectId] });
    res.json({ message: 'Project deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/projects/:projectId/members - add member
router.post('/:projectId/members', authenticate, requireProjectAccess, [
  body('email').isEmail().normalizeEmail(),
  body('role').optional().isIn(['admin', 'member']),
], async (req, res) => {
  if (req.user.role !== 'admin' && req.projectRole !== 'admin') {
    return res.status(403).json({ error: 'Project admin access required' });
  }

  const { email, role = 'member' } = req.body;

  try {
    const userResult = await db.execute({ sql: 'SELECT id, name, email FROM users WHERE email = ?', args: [email] });
    if (!userResult.rows.length) return res.status(404).json({ error: 'User not found' });

    const user = userResult.rows[0];
    const existing = await db.execute({
      sql: 'SELECT id FROM project_members WHERE project_id = ? AND user_id = ?',
      args: [req.params.projectId, user.id]
    });
    if (existing.rows.length) return res.status(409).json({ error: 'User already a member' });

    await db.execute({
      sql: 'INSERT INTO project_members (id, project_id, user_id, role) VALUES (?, ?, ?, ?)',
      args: [uuidv4(), req.params.projectId, user.id, role]
    });

    res.status(201).json({ member: { ...user, role } });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// DELETE /api/projects/:projectId/members/:userId
router.delete('/:projectId/members/:userId', authenticate, requireProjectAccess, async (req, res) => {
  if (req.user.role !== 'admin' && req.projectRole !== 'admin' && req.user.id !== req.params.userId) {
    return res.status(403).json({ error: 'Not authorized' });
  }
  try {
    await db.execute({
      sql: 'DELETE FROM project_members WHERE project_id = ? AND user_id = ?',
      args: [req.params.projectId, req.params.userId]
    });
    res.json({ message: 'Member removed' });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/projects/:projectId/members
router.get('/:projectId/members', authenticate, requireProjectAccess, async (req, res) => {
  try {
    const members = await db.execute({
      sql: `SELECT u.id, u.name, u.email, pm.role, pm.joined_at 
            FROM project_members pm JOIN users u ON pm.user_id = u.id 
            WHERE pm.project_id = ?`,
      args: [req.params.projectId]
    });
    res.json({ members: members.rows });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
