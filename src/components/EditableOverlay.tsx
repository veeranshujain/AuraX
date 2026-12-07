import React from 'react';
import { Pencil } from 'lucide-react';
import type { SiteContent } from '../data/products';

export type EditTarget =
  | {
      kind: 'SITE_CONTENT';
      field: keyof SiteContent;
      label: string;
      value: string;
      multiline?: boolean;
    }
  | {
      kind: 'PRODUCT_TEXT';
      productId: string;
      field:
        | 'title'
        | 'subtitle'
        | 'author'
        | 'editionLine'
        | 'shortFormat'
        | 'version'
        | 'shortDescription'
        | 'synopsis'
        | 'fullDescription'
        | 'detailsOverview'
        | 'includes'
        | 'fileSize'
        | 'pagesOrSpecs'
        | 'language'
        | 'deliverableNote';
      label: string;
      value: string;
      multiline?: boolean;
    }
  | {
      kind: 'PRODUCT_PRICING';
      productId: string;
      label: string;
    }
  | {
      kind: 'PRODUCT_RATING';
      productId: string;
      label: string;
    }
  | {
      kind: 'PRODUCT_IMAGE';
      productId: string;
      label: string;
      currentUrl?: string;
    }
  | {
      kind: 'PRODUCT_LIST';
      productId: string;
      field: 'highlights' | 'whatsIncluded' | 'tableOfContents' | 'tags';
      label: string;
      mode: 'lines' | 'comma';
    }
  | {
      kind: 'PRODUCT_SPECS';
      productId: string;
      label: string;
    }
  | {
      kind: 'PRODUCT_CUSTOM_SECTIONS';
      productId: string;
      label: string;
    }
  | {
      kind: 'PRODUCT_META';
      productId: string;
      label: string;
    }
  | {
      kind: 'INSIGHTS_META';
      field:
        | 'topRatedEyebrow'
        | 'topRatedHeading'
        | 'topRatedSubheading'
        | 'bestsellerEyebrow'
        | 'bestsellerHeading'
        | 'bestsellerBadgeLabel'
        | 'bestsellerCountLabel'
        | 'purchasedTodayEyebrow'
        | 'purchasedTodayHeading'
        | 'purchasedTodayUnitLabel';
      label: string;
      value: string;
    }
  | {
      kind: 'TOP_RATED_ITEM';
      index: number;
      label: string;
    }
  | {
      kind: 'BESTSELLER_ITEM';
      label: string;
    }
  | {
      kind: 'PURCHASED_TODAY_COUNT';
      label: string;
    }
  | {
      kind: 'INSIGHT_HIGHLIGHT';
      index: number;
      label: string;
    }
  | {
      kind: 'FAQ';
      faqId: string;
      label: string;
    };

interface EditableWrapperProps {
  active: boolean;
  label: string;
  onEdit: () => void;
  children: React.ReactNode;
  className?: string;
  badgePosition?: 'top-right' | 'top-left' | 'inline';
}

export const EditableWrapper: React.FC<EditableWrapperProps> = ({
  active,
  label,
  onEdit,
  children,
  className = '',
  badgePosition = 'top-right',
}) => {
  if (!active) {
    return <>{children}</>;
  }

  return (
    <div
      className={`group/edit relative rounded-[2px] outline-1 outline-dashed outline-[var(--cobalt)]/70 hover:outline-2 hover:outline-[var(--cobalt)] transition-all ${className}`}
    >
      {children}
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onEdit();
        }}
        title={`Edit ${label}`}
        aria-label={`Edit ${label}`}
        className={`z-30 h-6 w-6 rounded-full bg-[var(--cobalt)] text-white border border-white/80 shadow-md inline-flex items-center justify-center cursor-pointer hover:bg-[var(--ink)] transition-transform hover:scale-110 ${
          badgePosition === 'inline'
            ? 'ml-1.5 inline-flex align-middle'
            : badgePosition === 'top-left'
              ? 'absolute -top-2.5 -left-2.5'
              : 'absolute -top-2.5 -right-2.5'
        }`}
      >
        <Pencil className="w-3 h-3" strokeWidth={2} />
      </button>
    </div>
  );
};
