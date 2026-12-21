import React, { useState } from 'react';
import {
  Plus,
  Edit2,
  X,
  Save,
  Trash2,
  EyeOff,
  CheckCircle2,
  MapPin,
  Phone,
  Mail,
  User,
  Users as UsersIcon,
  UserPlus,
  UserMinus,
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import { Branch, User as UserType } from '../../types';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { FormError } from '../ui/FormError';

export const Branches: React.FC = () => {
  const { branches, users, updateUser, addBranch, updateBranch, deactivateBranch, activateBranch, deleteBranch } = useStore();
  const [showModal, setShowModal] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [confirmDeactivateId, setConfirmDeactivateId] = useState<string | null>(null);
  const [confirmActivateId, setConfirmActivateId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [staffBranch, setStaffBranch] = useState<Branch | null>(null);
  const [assignUserId, setAssignUserId] = useState('');
  const [formData, setFormData] = useState({
    name: '',
    address: '',
    phone: '',
    email: '',
    manager: '',
  });

  const staffCount = (branchId: string) =>
    users.filter((u) => u.branchId === branchId && u.isActive).length;

  const branchStaff = (branchId: string) =>
    users.filter((u) => u.branchId === branchId);

  /** Active users who are not already assigned to this branch. */
  const assignableUsers = (branchId: string) =>
    users.filter((u) => u.isActive && u.branchId !== branchId);

  const roleLabel = (role: string) => (role === 'admin' ? 'Admin' : 'Sales Rep');

  const branchNameFor = (id: string | null) => {
    if (!id) return 'No branch';
    return branches.find((b) => b.id === id)?.name || 'Unknown';
  };

  const handleAssign = () => {
    if (!staffBranch || !assignUserId) return;
    updateUser(assignUserId, { branchId: staffBranch.id });
    setAssignUserId('');
  };

  const handleUnassign = (user: UserType) => {
    updateUser(user.id, { branchId: null });
  };

  const openModal = (branch?: Branch) => {
    setError('');
    if (branch) {
      setEditingBranch(branch);
      setFormData({
        name: branch.name,
        address: branch.address,
        phone: branch.phone,
        email: branch.email,
        manager: branch.manager,
      });
    } else {
      setEditingBranch(null);
      setFormData({ name: '', address: '', phone: '', email: '', manager: '' });
    }
    setShowModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const name = formData.name.trim();
    if (!name) {
      setError('Branch name is required.');
      return;
    }
    const nameTaken = branches.some(
      (b) => b.id !== editingBranch?.id && b.name.toLowerCase() === name.toLowerCase()
    );
    if (nameTaken) {
      setError(`A branch named "${name}" already exists.`);
      return;
    }

    const cleanData = {
      name,
      address: formData.address.trim(),
      phone: formData.phone.trim(),
      email: formData.email.trim(),
      manager: formData.manager.trim(),
    };

    if (editingBranch) {
      updateBranch(editingBranch.id, cleanData);
    } else {
      addBranch({
        ...cleanData,
        id: `branch-${Date.now()}`,
        isActive: true,
        createdAt: new Date().toISOString(),
      });
    }
    setShowModal(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">Branches</h2>
          <p className="text-slate-500 dark:text-slate-400">{branches.length} branches</p>
        </div>
        <button
          onClick={() => openModal()}
          className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors self-start sm:self-auto"
        >
          <Plus size={18} />
          Add Branch
        </button>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50 dark:bg-slate-700/50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Branch</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden md:table-cell">Contact</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Manager</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Staff</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Status</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
              {branches.map((branch) => (
                <tr
                  key={branch.id}
                  onClick={() => setStaffBranch(branch)}
                  className="hover:bg-slate-50 dark:hover:bg-slate-700/30 cursor-pointer"
                >
                  <td className="px-4 py-4">
                    <button
                      onClick={(e) => { e.stopPropagation(); setStaffBranch(branch); }}
                      className="text-left group"
                      title="View branch staff"
                    >
                      <p className="font-medium text-slate-800 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                        {branch.name}
                      </p>
                      {branch.address && (
                        <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                          <MapPin size={12} />
                          {branch.address}
                        </p>
                      )}
                    </button>
                  </td>
                  <td className="px-4 py-4 text-xs text-slate-600 dark:text-slate-400 hidden md:table-cell">
                    {branch.phone && (
                      <p className="flex items-center gap-1">
                        <Phone size={12} />
                        {branch.phone}
                      </p>
                    )}
                    {branch.email && (
                      <p className="flex items-center gap-1 mt-0.5">
                        <Mail size={12} />
                        {branch.email}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-4 text-sm text-slate-600 dark:text-slate-400">
                    <span className="flex items-center gap-1">
                      <User size={14} className="text-slate-400" />
                      {branch.manager || '-'}
                    </span>
                  </td>
                  <td className="px-4 py-4">
                    <button
                      onClick={(e) => { e.stopPropagation(); setStaffBranch(branch); }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                        staffCount(branch.id) > 0
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 hover:bg-emerald-200 dark:hover:bg-emerald-900/50'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600'
                      }`}
                      title="View and manage branch staff"
                    >
                      <UsersIcon size={12} />
                      {staffCount(branch.id)}
                    </button>
                  </td>
                  <td className="px-4 py-4">
                    <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium ${
                      branch.isActive
                        ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                        : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-400'
                    }`}>
                      {branch.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-4 py-4 text-right">
                    <div
                      className="flex items-center justify-end gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        onClick={() => openModal(branch)}
                        className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                      >
                        <Edit2 size={16} />
                      </button>
                      {branch.isActive ? (
                        <button
                          onClick={() => setConfirmDeactivateId(branch.id)}
                          className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                          title="Deactivate branch"
                        >
                          <EyeOff size={16} />
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() => setConfirmActivateId(branch.id)}
                            className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                            title="Activate branch"
                          >
                            <CheckCircle2 size={16} />
                          </button>
                          {staffCount(branch.id) === 0 && (
                            <button
                              onClick={() => setConfirmDeleteId(branch.id)}
                              className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                              title="Delete branch"
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 overflow-y-auto flex items-start justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md my-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-semibold text-slate-800 dark:text-white">
                  {editingBranch ? 'Edit Branch' : 'Add Branch'}
                </h3>
                <button onClick={() => setShowModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Branch Name *</label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                  placeholder="e.g. Kampala Shop"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Address</label>
                <input
                  type="text"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Phone</label>
                <input
                  type="text"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Email</label>
                <input
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Manager</label>
                <input
                  type="text"
                  value={formData.manager}
                  onChange={(e) => setFormData({ ...formData, manager: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                />
              </div>
              <FormError message={error} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2">
                  <Save size={18} />
                  {editingBranch ? 'Update' : 'Add'} Branch
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Branch Staff Modal */}
      {staffBranch && (
        <div className="absolute inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0"
            onClick={() => setStaffBranch(null)}
          />
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col relative">
            <div className="p-5 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-emerald-100 dark:bg-emerald-900/30 rounded-lg flex items-center justify-center">
                  <UsersIcon size={20} className="text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-slate-800 dark:text-white">{staffBranch.name} — Staff</h3>
                  <p className="text-xs text-slate-500">{branchStaff(staffBranch.id).length} assigned user(s)</p>
                </div>
              </div>
              <button
                onClick={() => setStaffBranch(null)}
                className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"
              >
                <X size={20} className="text-slate-400" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              <div className="bg-emerald-50 dark:bg-slate-700/40 rounded-xl p-4 border border-emerald-200 dark:border-slate-600">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Assign new staff to {staffBranch.name}
                </p>
                <div className="flex gap-2">
                  <select
                    value={assignUserId}
                    onChange={(e) => setAssignUserId(e.target.value)}
                    className="flex-1 min-w-0 px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm"
                  >
                    <option value="">Select a user...</option>
                    {assignableUsers(staffBranch.id).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.firstName} {u.lastName} ({u.username}) — {roleLabel(u.role)} · {branchNameFor(u.branchId)}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={handleAssign}
                    disabled={!assignUserId}
                    className="shrink-0 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:bg-emerald-300 text-white rounded-lg flex items-center gap-2 text-sm font-medium transition-colors"
                  >
                    <UserPlus size={16} />
                    Assign
                  </button>
                </div>
                {assignableUsers(staffBranch.id).length === 0 && (
                  <p className="text-xs text-slate-500 mt-2">
                    All active users are already assigned to this branch.
                  </p>
                )}
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                  Admins can also be assigned to a branch to manage it directly. Admins with no branch manage all branches.
                </p>
              </div>

              {branchStaff(staffBranch.id).length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-4">
                  No staff assigned yet. Use the box above to assign users.
                </p>
              ) : (
                <div className="space-y-2">
                  {branchStaff(staffBranch.id).map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-700/40 rounded-xl border border-slate-200 dark:border-slate-600"
                    >
                      <div className="w-9 h-9 bg-slate-200 dark:bg-slate-600 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 text-sm font-medium shrink-0">
                        {u.firstName?.[0]}{u.lastName?.[0]}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-slate-800 dark:text-white truncate">
                          {u.firstName} {u.lastName}
                        </p>
                        <p className="text-xs text-slate-500 truncate">@{u.username}</p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                          u.role === 'admin'
                            ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'
                            : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
                        }`}>
                          {roleLabel(u.role)}
                        </span>
                        {!u.isActive && (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400">
                            Inactive
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => handleUnassign(u)}
                        className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                        title="Remove from branch"
                      >
                        <UserMinus size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmDeactivateId !== null}
        title="Deactivate Branch?"
        message="This branch will stop being selectable for new stock movements and sales. Its data is preserved."
        confirmLabel="Deactivate"
        onCancel={() => setConfirmDeactivateId(null)}
        onConfirm={() => {
          if (confirmDeactivateId) deactivateBranch(confirmDeactivateId);
          setConfirmDeactivateId(null);
        }}
      />

      <ConfirmDialog
        isOpen={confirmActivateId !== null}
        title="Activate Branch?"
        message="This branch becomes active again for stock and sales."
        confirmLabel="Activate"
        onCancel={() => setConfirmActivateId(null)}
        onConfirm={() => {
          if (confirmActivateId) activateBranch(confirmActivateId);
          setConfirmActivateId(null);
        }}
      />

      <ConfirmDialog
        isOpen={confirmDeleteId !== null}
        title="Delete Branch?"
        message="This permanently deletes the branch and its account balance/capital records. This cannot be undone. Branches with assigned staff cannot be deleted."
        confirmLabel="Delete"
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId) {
            if (staffBranch?.id === confirmDeleteId) setStaffBranch(null);
            deleteBranch(confirmDeleteId);
          }
          setConfirmDeleteId(null);
        }}
      />
    </div>
  );
};