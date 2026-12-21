import React from 'react';

export const FormError: React.FC<{ message: string }> = ({ message }) => {
  if (!message) return null;
  return (
    <p className="text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2">
      {message}
    </p>
  );
};