import React from 'react';

interface SkeletonCardProps {
  className?: string;
  iconSkeleton?: boolean;
  metaSkeletons?: number;
  amountSkeleton?: boolean;
}

export const SkeletonCard: React.FC<SkeletonCardProps> = ({ 
  className = "token-card token-card--skeleton",
  iconSkeleton = true,
  metaSkeletons = 1,
  amountSkeleton = true
}) => {
  // Determine the skeleton class based on the main className
  const isActivityCard = className.includes('activity-card');
  const skeletonClass = isActivityCard ? 'activity-card-skeleton' : 'token-card-skeleton';
  const iconClass = isActivityCard ? 'activity-card-icon' : 'token-card-icon';
  const metaClass = isActivityCard ? 'activity-card-meta' : 'token-card-meta';
  const amountClass = isActivityCard ? 'activity-card-amount' : 'token-card-amount';

  return (
    <div className={className} aria-hidden="true">
      {iconSkeleton && (
        <div className={iconClass}>
          <div className={skeletonClass} />
        </div>
      )}
      <div className={metaClass}>
        {Array.from({ length: metaSkeletons }, (_, index) => (
          <div key={index} className={skeletonClass} />
        ))}
      </div>
      {amountSkeleton && (
        <div className={amountClass}>
          <div className={skeletonClass} />
        </div>
      )}
    </div>
  );
};

export default SkeletonCard;
