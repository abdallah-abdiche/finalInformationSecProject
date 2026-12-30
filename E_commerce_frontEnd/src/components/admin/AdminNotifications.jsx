import { useState, useEffect, useRef, useCallback } from 'react';
import { fetchAdminAnalytics, fetchAdminOrders } from '../../api/admin';
import { fetchAdminSupportTickets } from '../../api/support';
import { fetchAdminThemesApi } from '../../api/themes';

const READ_STORAGE_KEY = 'admin_read_notifications';

const TYPE_META = {
  order: { icon: 'fa-solid fa-receipt', label: 'Order' },
  support: { icon: 'fa-solid fa-headset', label: 'Support' },
  theme: { icon: 'fa-solid fa-palette', label: 'Theme' },
  stock: { icon: 'fa-solid fa-triangle-exclamation', label: 'Stock' },
};

function loadReadIds() {
  try {
    const raw = localStorage.getItem(READ_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatRelativeTime(dateValue) {
  if (!dateValue) return '';
  const ts = new Date(dateValue).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

function getLowestVariantStock(product) {
  const variants = product?.variants || [];
  if (!variants.length) return 0;
  return Math.min(...variants.map((v) => Number(v.stock ?? 0)));
}

async function fetchNotificationItems() {
  const [ordersRes, ticketsRes, analyticsRes, themesRes] = await Promise.allSettled([
    fetchAdminOrders(),
    fetchAdminSupportTickets(),
    fetchAdminAnalytics(),
    fetchAdminThemesApi(),
  ]);

  const items = [];

  if (ordersRes.status === 'fulfilled') {
    const orders = ordersRes.value?.data || ordersRes.value || [];
    orders
      .filter((o) => o.status === 'pending')
      .forEach((o) => {
        const customer =
          o.user?.name ||
          `${o.shipping_first_name || ''} ${o.shipping_last_name || ''}`.trim() ||
          'Customer';
        items.push({
          id: `order-${o.id}`,
          type: 'order',
          title: `Pending Order #${o.order_number || o.id}`,
          subtitle: `${customer} • $${Number(o.grand_total || 0).toFixed(2)}`,
          createdAt: o.created_at,
          targetTab: 'orders',
        });
      });
  }

  if (ticketsRes.status === 'fulfilled') {
    const tickets = ticketsRes.value?.data || ticketsRes.value || [];
    tickets
      .filter((t) => t.status === 'open')
      .forEach((t) => {
        items.push({
          id: `support-${t.id}`,
          type: 'support',
          title: t.subject || `Ticket ${t.ticket_number || t.id}`,
          subtitle: `${t.user_name || t.email || 'User'} • ${t.priority || 'medium'} priority`,
          createdAt: t.created_at,
          targetTab: 'support',
        });
      });
  }

  if (themesRes.status === 'fulfilled') {
    const themes = themesRes.value?.data || themesRes.value || [];
    themes
      .filter((th) => th.status === 'pending')
      .forEach((th) => {
        items.push({
          id: `theme-${th.id}`,
          type: 'theme',
          title: `Theme "${th.name}" pending review`,
          subtitle: `Submitted by ${th.author || 'User'}`,
          createdAt: th.created_at,
          targetTab: 'themes',
        });
      });
  }

  if (analyticsRes.status === 'fulfilled') {
    const lowStock = analyticsRes.value?.low_stock_products || [];
    lowStock.forEach((p) => {
      const minStock = getLowestVariantStock(p);
      items.push({
        id: `stock-${p.id}-${minStock}`,
        type: 'stock',
        title: `Low stock: ${p.name}`,
        subtitle: minStock <= 0 ? 'Out of stock in a variant' : `Only ${minStock} left in stock`,
        createdAt: p.updated_at || p.created_at,
        targetTab: 'products',
      });
    });
  }

  items.sort((a, b) => {
    const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tB - tA;
  });

  return items;
}

function AdminNotifications({ activeTab, onNavigate }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [readIds, setReadIds] = useState(loadReadIds);
  const containerRef = useRef(null);

  const handleRefresh = useCallback(async () => {
    setLoading(true);
    try {
      const items = await fetchNotificationItems();
      setNotifications(items);
    } catch (err) {
      console.error('Error loading admin notifications:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchNotificationItems()
      .then((items) => {
        if (!cancelled) setNotifications(items);
      })
      .catch((err) => console.error('Error loading admin notifications:', err));

    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  useEffect(() => {
    const interval = setInterval(() => {
      fetchNotificationItems()
        .then((items) => setNotifications(items))
        .catch((err) => console.error('Error loading admin notifications:', err));
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };

    const handleEscape = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  const persistReadIds = (nextIds) => {
    setReadIds(nextIds);
    try {
      localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(nextIds));
    } catch {
      // ignore storage errors
    }
  };

  const handleMarkAllRead = () => {
    const allIds = Array.from(new Set([...readIds, ...notifications.map((n) => n.id)]));
    persistReadIds(allIds);
  };

  const handleItemClick = (item) => {
    if (!readIds.includes(item.id)) {
      persistReadIds([...readIds, item.id]);
    }
    setOpen(false);
    if (onNavigate && item.targetTab) {
      onNavigate(item.targetTab);
    }
  };

  const readSet = new Set(readIds);
  const unreadCount = notifications.filter((n) => !readSet.has(n.id)).length;

  return (
    <div className="admin-notif-wrapper" ref={containerRef}>
      <button
        type="button"
        className={`user-btn admin-notif-btn ${open ? 'active' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Notifications"
        aria-expanded={open}
        title="Notifications"
      >
        <i className={unreadCount > 0 ? 'fa-solid fa-bell' : 'fa-regular fa-bell'}></i>
        {unreadCount > 0 && (
          <span className="admin-notif-badge">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="admin-notif-dropdown" role="dialog" aria-label="Admin notifications">
          <div className="admin-notif-header">
            <div className="admin-notif-title-group">
              <span className="admin-notif-heading">Notifications</span>
              {unreadCount > 0 && (
                <span className="admin-notif-count-pill">{unreadCount} new</span>
              )}
            </div>
            <div className="admin-notif-controls">
              {unreadCount > 0 && (
                <button
                  type="button"
                  className="admin-notif-text-btn"
                  onClick={handleMarkAllRead}
                >
                  Mark all read
                </button>
              )}
              <button
                type="button"
                className="admin-notif-icon-btn"
                onClick={handleRefresh}
                title="Refresh notifications"
                aria-label="Refresh notifications"
              >
                <i className={`fa-solid fa-rotate-right ${loading ? 'fa-spin' : ''}`}></i>
              </button>
            </div>
          </div>

          <div className="admin-notif-list">
            {loading && notifications.length === 0 ? (
              <div className="admin-notif-empty">
                <i className="fa-solid fa-circle-notch fa-spin"></i>
                <p>Checking notifications...</p>
              </div>
            ) : notifications.length === 0 ? (
              <div className="admin-notif-empty">
                <i className="fa-regular fa-bell-slash"></i>
                <p>All caught up! No new notifications.</p>
              </div>
            ) : (
              notifications.map((item) => {
                const isUnread = !readSet.has(item.id);
                const meta = TYPE_META[item.type] || TYPE_META.order;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`admin-notif-item ${isUnread ? 'unread' : ''}`}
                    onClick={() => handleItemClick(item)}
                  >
                    <span className={`admin-notif-icon type-${item.type}`}>
                      <i className={meta.icon}></i>
                    </span>
                    <span className="admin-notif-body">
                      <span className="admin-notif-item-top">
                        <span className="admin-notif-item-title">{item.title}</span>
                        {isUnread && <span className="admin-notif-unread-dot" />}
                      </span>
                      <span className="admin-notif-item-sub">{item.subtitle}</span>
                      {item.createdAt && (
                        <span className="admin-notif-item-time">
                          {formatRelativeTime(item.createdAt)}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminNotifications;
