import {ShoppingBag, User} from 'lucide-react';
import {BRAND_LOGO, BRAND_NAME} from '../data/catalog';
import type {AppView} from '../types';
import {PWAInstallButton} from './PWAInstallPrompt';

interface HeaderProps {
  activeView: AppView;
  cartCount: number;
  onOpenCart: () => void;
  onSelectView: (view: AppView) => void;
  onOpenMainStorefront?: () => void;
  onNavigateSection: (sectionId: string) => void;
  onOpenAuth?: (mode?: 'signin' | 'signup') => void;
  isSignedIn?: boolean;
  authLabel?: string;
  resellerUnreadCount?: number;
  canAccessAdmin?: boolean;
}

export function Header({
  activeView,
  cartCount,
  onOpenCart,
  onSelectView,
  onOpenMainStorefront,
  onNavigateSection,
  onOpenAuth,
  isSignedIn = false,
  authLabel = 'Sign In',
  resellerUnreadCount = 0,
  canAccessAdmin = false,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-40 h-16 bg-[#FDF5F2]/94 backdrop-blur-md border-b border-[#E6C9BD]">
      <div className="max-w-7xl mx-auto h-full px-6 lg:px-10 flex items-center justify-between gap-8">
        {/* Zone 1: Single-element brand lockup */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            if (onOpenMainStorefront) {
              onOpenMainStorefront();
            } else {
              onSelectView('storefront');
              onNavigateSection('top');
            }
          }}
          className="inline-flex items-center gap-3 font-display text-2xl sm:text-[26px] font-semibold tracking-[0.03em] text-[#522B14] hover:text-[#8C5A2B] transition-colors duration-200 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#B6824B] focus-visible:outline-offset-4"
        >
          <img
            src={BRAND_LOGO}
            alt=""
            aria-hidden="true"
            className="w-9 h-9 rounded-full object-cover border border-[#D4A67C]/70 shrink-0"
          />
          <span>{BRAND_NAME}</span>
        </a>

        {/* Zone 2: 4 concise single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm text-[#78523B]"
        >
          <button
            type="button"
            onClick={() => {
              if (onOpenMainStorefront) {
                onOpenMainStorefront();
                onNavigateSection('collection');
              } else {
                onSelectView('storefront');
                window.setTimeout(() => onNavigateSection('collection'), 60);
              }
            }}
            className={`py-1 border-b transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'storefront'
                ? 'border-[#B6824B] text-[#522B14] font-medium'
                : 'border-transparent hover:border-[#B6824B] hover:text-[#522B14]'
            }`}
          >
            Collection
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectView('reseller');
              window.scrollTo({top: 0, behavior: 'smooth'});
            }}
            className={`py-1 border-b transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              activeView === 'reseller'
                ? 'border-[#B6824B] text-[#522B14] font-medium'
                : 'border-transparent hover:border-[#B6824B] hover:text-[#522B14]'
            }`}
          >
            <span>Resellers</span>
            {resellerUnreadCount > 0 && (
              <span
                title={`${resellerUnreadCount} new jewellery alert${resellerUnreadCount === 1 ? '' : 's'}`}
                className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-semibold bg-[#5A3118] text-[#FFFBF9] rounded-full tabular-nums"
              >
                {resellerUnreadCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectView('supplier');
              window.scrollTo({top: 0, behavior: 'smooth'});
            }}
            className={`py-1 border-b transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'supplier'
                ? 'border-[#B6824B] text-[#522B14] font-medium'
                : 'border-transparent hover:border-[#B6824B] hover:text-[#522B14]'
            }`}
          >
            Suppliers
          </button>
          {canAccessAdmin && (
            <button
              type="button"
              onClick={() => {
                onSelectView('admin');
                window.scrollTo({top: 0, behavior: 'smooth'});
              }}
              className={`py-1 border-b transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'admin'
                  ? 'border-[#B6824B] text-[#522B14] font-medium'
                  : 'border-transparent hover:border-[#B6824B] hover:text-[#522B14]'
              }`}
            >
              Owner Admin
            </button>
          )}
        </nav>

        {/* Zone 3: Install PWA, Account & primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
          {onOpenAuth &&
            (isSignedIn ? (
              <button
                type="button"
                onClick={() => onOpenAuth('signin')}
                className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium border border-[#DFC1B4] bg-[#FFFBF9] text-[#522B14] hover:border-[#8C5A2B] transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B6824B] focus-visible:outline-offset-2"
              >
                <User className="w-4 h-4 text-[#8C5A2B] shrink-0" aria-hidden="true" />
                <span className="max-w-[96px] truncate">{authLabel}</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenAuth('signin')}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium border border-[#DFC1B4] bg-[#FFFBF9] text-[#522B14] hover:border-[#8C5A2B] transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B6824B] focus-visible:outline-offset-2"
                >
                  <User className="w-3.5 h-3.5 text-[#8C5A2B] shrink-0" aria-hidden="true" />
                  <span>Partner Login</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="hidden sm:inline-flex items-center min-h-[40px] px-3 py-2 text-xs sm:text-sm font-medium text-[#522B14] hover:text-[#8C5A2B] underline underline-offset-4 transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sign Up
                </button>
              </div>
            ))}
          {activeView === 'storefront' ? (
            <button
              type="button"
              onClick={onOpenCart}
              aria-label={`Open shopping bag, ${cartCount} items`}
              className="inline-flex items-center gap-2.5 min-h-[40px] px-5 py-2 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B6824B] focus-visible:outline-offset-2"
            >
              <ShoppingBag className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">
                {cartCount > 0 ? `Bag (${cartCount})` : 'Bag'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (onOpenMainStorefront) {
                  onOpenMainStorefront();
                } else {
                  onSelectView('storefront');
                  window.scrollTo({top: 0, behavior: 'smooth'});
                }
              }}
              className="inline-flex items-center gap-2 min-h-[40px] px-5 py-2 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B6824B] focus-visible:outline-offset-2"
            >
              <span>View Storefront</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
