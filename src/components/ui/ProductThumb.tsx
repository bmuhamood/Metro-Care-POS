import React from 'react';
import { Package } from 'lucide-react';

interface ProductThumbProps {
  src?: string | null;
  alt?: string;
  className?: string;
  iconClassName?: string;
}

export const ProductThumb: React.FC<ProductThumbProps> = ({
  src,
  alt = 'product',
  className = 'w-10 h-10 rounded-lg',
  iconClassName = 'w-5 h-5',
}) => {
  if (src) {
    return (
      <img
        src={src}
        alt={alt}
        className={`${className} object-cover shrink-0`}
      />
    );
  }
  return (
    <div
      className={`${className} bg-slate-100 dark:bg-slate-700 flex items-center justify-center shrink-0`}
    >
      <Package size={20} className={`text-slate-400 ${iconClassName}`} />
    </div>
  );
};