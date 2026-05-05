const jwt = require('jsonwebtoken');
const { db } = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'teamsync-super-secret-key-change-in-production';

const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET);

    const result = await db.execute({
      sql: 'SELECT id, name, email, role FROM users WHERE id = ?',
      args: [decoded.userId]
    });

    if (!result.rows.length) {
      return res.status(401).json({ error: 'User not found' });
    }

    req.user = result.rows[0];
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid token' });
  }
};

const requireAdmin = (req, res, next) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
};

const requireProjectAccess = async (req, res, next) => {
  try {
    const projectId = req.params.projectId || req.body.project_id;
    if (!projectId) return next();

    // Global admins bypass project membership
    if (req.user.role === 'admin') {
      const proj = await db.execute({
        sql: 'SELECT * FROM projects WHERE id = ?',
        args: [projectId]
      });
      if (!proj.rows.length) return res.status(404).json({ error: 'Project not found' });
      req.project = proj.rows[0];
      return next();
    }

    const result = await db.execute({
      sql: `SELECT p.*, pm.role as member_role 
            FROM projects p 
            JOIN project_members pm ON p.id = pm.project_id 
            WHERE p.id = ? AND pm.user_id = ?`,
      args: [projectId, req.user.id]
    });

    if (!result.rows.length) {
      return res.status(403).json({ error: 'Access denied to this project' });
    }

    req.project = result.rows[0];
    req.projectRole = result.rows[0].member_role;
    next();
  } catch (err) {
    next(err);
  }
};

module.exports = { authenticate, requireAdmin, requireProjectAccess, JWT_SECRET };
