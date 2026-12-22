import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../cn';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import { DESK_MEDIA_QUERY, useMediaQuery } from '../../hooks/useMediaQuery';
import { useDismiss, useFocusTrap } from '../../internal/overlay';
import { useOptionalLocation } from '../../internal/useOptionalNavigate';

export interface DeskLayoutContextValue {
  /** Desktop icon rail state (persisted). */
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  /** Mobile off-canvas navigation state. */
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  /** Collapses/expands the rail on desktop; opens/closes the drawer below 1024 px. */
  toggleSidebar: () => void;
  /** True from 1024 px (persistent sidebar). */
  isDesktop: boolean;
  /** Collapsed rail is showing (desktop and collapsed). */
  isRail: boolean;
  sidebarId: string;
}

const DeskLayoutContext = createContext<DeskLayoutContextValue | null>(null);

/** Layout state for header and sidebar parts. Returns a static fallback outside <DeskLayout>. */
export function useDeskLayout(): DeskLayoutContextValue {
  const context = useContext(DeskLayoutContext);
  return (
    context ?? {
      collapsed: false,
      setCollapsed: () => {},
      drawerOpen: false,
      setDrawerOpen: () => {},
      toggleSidebar: () => {},
      isDesktop: true,
      isRail: false,
      sidebarId: 'desk-sidebar',
    }
  );
}

export interface DeskLayoutProps {
  /** <Sidebar> content. */
  sidebar: ReactNode;
  /** <Header> content. */
  header?: ReactNode;
  children: ReactNode;
  /** localStorage key for the collapsed rail. One per portal. */
  storageKey?: string;
  /** Contained preview (gallery): no viewport-height sidebar. */
  embedded?: boolean;
  /** Text of the skip link. */
  skipLinkLabel?: string;
  className?: string;
}

/**
 * Desk shell (S02/C01): dark 233 px sidebar, sticky 72 px header, page content. From 1024 px the
 * sidebar collapses to a 72 px icon rail (persisted); below it becomes an off-canvas drawer with a
 * scrim, focus trap and Esc to close.
 */
export function DeskLayout({
  sidebar,
  header,
  children,
  storageKey = 'solara.desk.sidebarCollapsed',
  embedded = false,
  skipLinkLabel = 'Skip to main content',
  className,
}: DeskLayoutProps) {
  const [collapsed, setCollapsedStored] = useLocalStorage<boolean>(storageKey, false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const isDesktop = useMediaQuery(DESK_MEDIA_QUERY, true);
  const sidebarRef = useRef<HTMLElement>(null);
  const baseId = useId();
  const sidebarId = `${baseId}-sidebar`;
  const mainId = `${baseId}-main`;
  const location = useOptionalLocation();
  const drawerActive = drawerOpen && !isDesktop;

  // Close the drawer when the route changes or the viewport grows to desktop.
  useEffect(() => {
    setDrawerOpen(false);
  }, [location?.pathname, location?.search]);
  useEffect(() => {
    if (isDesktop) setDrawerOpen(false);
  }, [isDesktop]);

  useFocusTrap(sidebarRef, drawerActive);
  useDismiss({ active: drawerActive, refs: [sidebarRef], outside: false, onDismiss: () => setDrawerOpen(false) });

  const setCollapsed = useCallback((next: boolean) => setCollapsedStored(next), [setCollapsedStored]);
  const toggleSidebar = useCallback(() => {
    if (isDesktop) setCollapsedStored((current) => !current);
    else setDrawerOpen((current) => !current);
  }, [isDesktop, setCollapsedStored]);

  const value = useMemo<DeskLayoutContextValue>(
    () => ({ collapsed, setCollapsed, drawerOpen: drawerActive, setDrawerOpen, toggleSidebar, isDesktop, isRail: isDesktop && collapsed, sidebarId }),
    [collapsed, setCollapsed, drawerActive, toggleSidebar, isDesktop, sidebarId],
  );

  return (
    <DeskLayoutContext.Provider value={value}>
      <div
        className={cn('desk', className)}
        data-collapsed={isDesktop && collapsed ? 'true' : undefined}
        data-drawer-open={drawerActive ? 'true' : undefined}
        data-embedded={embedded ? 'true' : undefined}
      >
        <a className="skip-link" href={`#${mainId}`}>
          {skipLinkLabel}
        </a>
        <aside
          ref={sidebarRef}
          id={sidebarId}
          className="desk-sidebar"
          aria-label={drawerActive ? 'Navigation menu' : 'Sidebar'}
          inert={!isDesktop && !drawerOpen ? true : undefined}
          role={drawerActive ? 'dialog' : undefined}
          aria-modal={drawerActive ? 'true' : undefined}
        >
          {sidebar}
        </aside>
        {drawerActive ? <div className="desk-scrim" aria-hidden="true" onClick={() => setDrawerOpen(false)} /> : null}
        <div className="desk-main">
          {header}
          <main id={mainId} className="desk-content" tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>
    </DeskLayoutContext.Provider>
  );
}
