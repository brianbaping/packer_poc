/**
 * useUserManagement — CRUD operations via /api/users.
 */
import { useState, useEffect, useCallback } from 'react';
import { loggedFetch, ENDPOINTS } from '@packing/shared';

export function useUserManagement({ isOpen, toast }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const response = await loggedFetch(ENDPOINTS.USERS);
      if (response.ok) {
        const data = await response.json();
        setUsers(data);
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('Error fetching users:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      fetchUsers();
    }
  }, [isOpen, fetchUsers]);

  const createUser = useCallback(
    async (userData) => {
      try {
        const response = await loggedFetch(ENDPOINTS.USERS, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(userData),
        });

        if (response.ok) {
          toast?.success('User created successfully');
          await fetchUsers();
          return true;
        } else {
          const error = await response.json().catch(() => ({}));
          toast?.error(`Error: ${error.message || error.error || 'Failed to create user'}`);
          return false;
        }
      } catch (err) {
        toast?.error('Error creating user');
        return false;
      }
    },
    [fetchUsers, toast]
  );

  const deleteUser = useCallback(
    async (userId) => {
      try {
        const response = await loggedFetch(ENDPOINTS.USER_BY_ID(userId), {
          method: 'DELETE',
        });

        if (response.ok) {
          toast?.success('User deleted');
          await fetchUsers();
          return true;
        } else {
          toast?.error('Failed to delete user');
          return false;
        }
      } catch (err) {
        toast?.error('Error deleting user');
        return false;
      }
    },
    [fetchUsers, toast]
  );

  return {
    users,
    loading,
    createUser,
    deleteUser,
    fetchUsers,
  };
}
