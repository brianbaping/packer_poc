/**
 * UserManagementModal — Lazy-loaded modal for CRUD user management.
 */
import { useState } from 'react';

export default function UserManagementModal({ users, onCreateUser, onDeleteUser, onClose }) {
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({
    username: '',
    password: '',
    displayName: '',
    roles: [],
  });
  const [error, setError] = useState('');

  const toggleRole = (role) => {
    setFormData((prev) => ({
      ...prev,
      roles: prev.roles.includes(role)
        ? prev.roles.filter((r) => r !== role)
        : [...prev.roles, role],
    }));
  };

  const handleCreate = async () => {
    setError('');
    if (!formData.username.trim()) {
      setError('Username is required');
      return;
    }
    if (!formData.password || formData.password.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    if (formData.roles.length === 0) {
      setError('At least one role is required');
      return;
    }

    const success = await onCreateUser({
      username: formData.username.trim(),
      password: formData.password,
      displayName: formData.displayName.trim() || formData.username.trim(),
      roles: formData.roles,
    });

    if (success) {
      setFormData({ username: '', password: '', displayName: '', roles: [] });
      setShowForm(false);
    }
  };

  return (
    <div style={overlayStyle}>
      <div style={modalStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 16,
          }}
        >
          <h3 style={{ margin: 0 }}>User Management</h3>
          <button onClick={onClose} style={{ cursor: 'pointer' }}>
            Close
          </button>
        </div>

        <button
          onClick={() => setShowForm(!showForm)}
          style={{ marginBottom: 12, cursor: 'pointer' }}
        >
          {showForm ? 'Cancel' : 'Add New User'}
        </button>

        {showForm && (
          <div
            style={{ padding: 12, border: '1px solid #e2e8f0', borderRadius: 8, marginBottom: 16 }}
          >
            {error && <div style={{ color: '#c53030', marginBottom: 8 }}>{error}</div>}
            <div style={{ marginBottom: 8 }}>
              <label style={{ display: 'block', marginBottom: 2, fontSize: 13 }}>Username</label>
              <input
                value={formData.username}
                onChange={(e) => setFormData((p) => ({ ...p, username: e.target.value }))}
                style={{ width: '100%', padding: 6, boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ marginBottom: 8 }}>
              <label style={{ display: 'block', marginBottom: 2, fontSize: 13 }}>Password</label>
              <input
                type="password"
                value={formData.password}
                onChange={(e) => setFormData((p) => ({ ...p, password: e.target.value }))}
                style={{ width: '100%', padding: 6, boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ marginBottom: 8 }}>
              <label style={{ display: 'block', marginBottom: 2, fontSize: 13 }}>
                Display Name
              </label>
              <input
                value={formData.displayName}
                onChange={(e) => setFormData((p) => ({ ...p, displayName: e.target.value }))}
                style={{ width: '100%', padding: 6, boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ marginBottom: 8 }}>
              <label style={{ display: 'block', marginBottom: 2, fontSize: 13 }}>Roles</label>
              {['packer', 'supervisor', 'admin'].map((role) => (
                <label key={role} style={{ marginRight: 12 }}>
                  <input
                    type="checkbox"
                    checked={formData.roles.includes(role)}
                    onChange={() => toggleRole(role)}
                  />{' '}
                  {role}
                </label>
              ))}
            </div>
            <button
              onClick={handleCreate}
              style={{
                padding: '6px 12px',
                backgroundColor: '#3182ce',
                color: 'white',
                border: 'none',
                borderRadius: 4,
                cursor: 'pointer',
              }}
            >
              Create User
            </button>
          </div>
        )}

        <div style={{ maxHeight: 300, overflowY: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={thStyle}>Username</th>
                <th style={thStyle}>Display Name</th>
                <th style={thStyle}>Roles</th>
                <th style={thStyle}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {(users || []).map((user) => (
                <tr key={user.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                  <td style={tdStyle}>{user.username}</td>
                  <td style={tdStyle}>{user.display_name || user.displayName || '-'}</td>
                  <td style={tdStyle}>
                    {Array.isArray(user.roles) ? user.roles.join(', ') : user.roles}
                  </td>
                  <td style={tdStyle}>
                    <button
                      onClick={() => onDeleteUser(user.id)}
                      style={{ fontSize: 12, cursor: 'pointer', color: '#c53030' }}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const overlayStyle = {
  position: 'fixed',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  backgroundColor: 'rgba(0,0,0,0.5)',
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  zIndex: 1000,
};
const modalStyle = {
  backgroundColor: 'white',
  padding: 24,
  borderRadius: 8,
  width: 600,
  maxWidth: '90vw',
};
const thStyle = {
  textAlign: 'left',
  padding: '8px 12px',
  borderBottom: '2px solid #cbd5e0',
  fontSize: 13,
};
const tdStyle = { padding: '6px 12px', fontSize: 13 };
