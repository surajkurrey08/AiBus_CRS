export function OwnerNavIcon({
  id,
  size = 20,
}: {
  id: string;
  size?: number;
}) {
  const props = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    xmlns: "http://www.w3.org/2000/svg",
    "aria-hidden": true as const,
    style: { flexShrink: 0, display: "block" },
  };

  switch (id) {
    case "dashboard":
    case "Overview":
      return (
        <svg {...props}>
          <path d="M3 10.5L12 3.2L21 10.5V20C21 20.55 20.55 21 20 21H4C3.45 21 3 20.55 3 20V10.5Z" fill="#E5E7EB" />
          <path d="M1.8 11.2L12 2.8L22.2 11.2" stroke="#D94848" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="8.2" y="10.2" width="3.3" height="3.3" rx="0.7" fill="#EF4444" />
          <rect x="12.5" y="10.2" width="3.3" height="3.3" rx="0.7" fill="#3B82F6" />
          <rect x="8.2" y="14.5" width="3.3" height="3.3" rx="0.7" fill="#22C55E" />
          <rect x="12.5" y="14.5" width="3.3" height="3.3" rx="0.7" fill="#F59E0B" />
        </svg>
      );

    case "Fleet and Operations":
    case "vehicles":
      return (
        <svg {...props}>
          <rect x="3.5" y="4.5" width="17" height="14" rx="3.2" fill="#EA580C" />
          <rect x="5" y="6.2" width="14" height="5.8" rx="1.2" fill="#BAE6FD" />
          <rect x="3.5" y="13.2" width="17" height="5" rx="1.5" fill="#F3F4F6" />
          <circle cx="7.2" cy="15.7" r="1.1" fill="#F59E0B" />
          <circle cx="16.8" cy="15.7" r="1.1" fill="#F59E0B" />
          <rect x="5.5" y="18.2" width="2.8" height="2.3" rx="0.8" fill="#1F2937" />
          <rect x="15.7" y="18.2" width="2.8" height="2.3" rx="0.8" fill="#1F2937" />
        </svg>
      );

    case "safety-check":
      return (
        <svg {...props}>
          <rect x="4" y="3.5" width="13.5" height="17" rx="2.2" fill="#93C5FD" />
          <rect x="6.5" y="2.2" width="8.5" height="3.2" rx="1.2" fill="#2563EB" />
          <path d="M7.2 10.5L9.5 12.8L14 8.2" stroke="#1D4ED8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M7.2 15.8H12.5" stroke="#1E40AF" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="17.8" cy="15.5" r="3.8" fill="#EF4444" />
          <path d="M16.4 15.5L17.4 16.5L19.4 14.3" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case "documents":
    case "document-requests":
      return (
        <svg {...props}>
          <path d="M3 6.5C3 5.4 3.9 4.5 5 4.5H9.6L11.4 6.5H19C20.1 6.5 21 7.4 21 8.5V18C21 19.1 20.1 20 19 20H5C3.9 20 3 19.1 3 18V6.5Z" fill="#60A5FA" />
          <rect x="6.5" y="10" width="11" height="6.8" rx="1.2" fill="#EFF6FF" />
          <path d="M8.5 13H15.5M8.5 15.2H13" stroke="#2563EB" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );

    case "trips":
      return (
        <svg {...props}>
          <rect x="3.5" y="4.5" width="17" height="16" rx="2.5" fill="#E0F2FE" />
          <path d="M3.5 7C3.5 5.62 4.62 4.5 6 4.5H18C19.38 4.5 20.5 5.62 20.5 7V9.5H3.5V7Z" fill="#0284C7" />
          <circle cx="12" cy="14.8" r="3.8" fill="#38BDF8" />
          <path d="M12 13V15L13.5 16" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );

    case "operators":
      return (
        <svg {...props}>
          <rect x="3" y="6" width="8.5" height="14.5" rx="1.6" fill="#3B82F6" />
          <rect x="12.5" y="3.5" width="8.5" height="17" rx="1.6" fill="#6366F1" />
          <rect x="5" y="9" width="2" height="2" rx="0.4" fill="#DBEAFE" />
          <rect x="8" y="9" width="2" height="2" rx="0.4" fill="#DBEAFE" />
          <rect x="5" y="12.5" width="2" height="2" rx="0.4" fill="#DBEAFE" />
          <rect x="14.5" y="7" width="2" height="2" rx="0.4" fill="#E0E7FF" />
          <rect x="17.5" y="7" width="2" height="2" rx="0.4" fill="#E0E7FF" />
          <rect x="14.5" y="10.5" width="2" height="2" rx="0.4" fill="#E0E7FF" />
          <rect x="17.5" y="10.5" width="2" height="2" rx="0.4" fill="#E0E7FF" />
        </svg>
      );

    case "Booking Management":
    case "bookings-all":
      return (
        <svg {...props}>
          <path d="M3 8.2C3 7.1 3.9 6.2 5 6.2H19C20.1 6.2 21 7.1 21 8.2V10.1C19.9 10.1 19 11 19 12.1C19 13.2 19.9 14.1 21 14.1V16C21 17.1 20.1 18 19 18H5C3.9 18 3 17.1 3 16V14.1C4.1 14.1 5 13.2 5 12.1C5 11 4.1 10.1 3 10.1V8.2Z" fill="#EC4899" />
          <path d="M9.5 6.5V17.7" stroke="#FCE7F3" strokeWidth="1.5" strokeDasharray="2 2" />
          <circle cx="15" cy="12" r="2.2" fill="#FDE047" />
        </svg>
      );

    case "Finance":
    case "invoices":
      return (
        <svg {...props}>
          <path d="M5.5 3.5H14.5L18.5 7.5V19.5C18.5 20.33 17.83 21 17 21H5.5C4.67 21 4 20.33 4 19.5V5C4 4.17 4.67 3.5 5.5 3.5Z" fill="#E2E8F0" />
          <path d="M14.5 3.5V7.5H18.5" fill="#94A3B8" />
          <circle cx="10.2" cy="12.5" r="3.5" fill="#F59E0B" />
          <path d="M10.2 9V12.5H13.7C13.7 10.57 12.13 9 10.2 9Z" fill="#3B82F6" />
          <circle cx="16.8" cy="17.5" r="3.4" fill="#2563EB" />
          <path d="M15.4 17.5L16.4 18.5L18.3 16.4" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case "Emergency":
    case "sos-alerts":
      return (
        <svg {...props}>
          <path d="M7 16C7 11.58 9.24 8 12 8C14.76 8 17 11.58 17 16H7Z" fill="#EF4444" />
          <path d="M10 11C10 9.9 10.9 9 12 9V14H10V11Z" fill="#FCA5A5" />
          <rect x="5" y="16" width="14" height="3.2" rx="1.2" fill="#475569" />
          <path d="M12 3.2V5.2M5.5 5.8L7 7.2M18.5 5.8L17 7.2" stroke="#EF4444" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );

    case "notifications":
      return (
        <svg {...props}>
          <path d="M12 3.5C8.96 3.5 6.5 5.96 6.5 9V13.5L4.8 16.2C4.5 16.7 4.86 17.3 5.44 17.3H18.56C19.14 17.3 19.5 16.7 19.2 16.2L17.5 13.5V9C17.5 5.96 15.04 3.5 12 3.5Z" fill="#F59E0B" />
          <path d="M9.8 18.2C10.1 19.4 11 20.2 12 20.2C13 20.2 13.9 19.4 14.2 18.2H9.8Z" fill="#B45309" />
          <circle cx="17.5" cy="6.5" r="2.6" fill="#EF4444" stroke="#FFFFFF" strokeWidth="1.2" />
        </svg>
      );

    case "Account":
    case "profile":
      return (
        <svg {...props}>
          <rect x="3.5" y="5.5" width="15" height="14.5" rx="3.2" fill="#4F46E5" />
          <circle cx="11" cy="10.4" r="2.6" fill="#E0E7FF" />
          <path d="M6.8 16.8C7.5 14.7 9.1 13.8 11 13.8C12.9 13.8 14.5 14.7 15.2 16.8" fill="#E0E7FF" />
          <circle cx="17.8" cy="7.2" r="3.4" fill="#0EA5E9" stroke="#FFFFFF" strokeWidth="1.2" />
          <circle cx="17.8" cy="7.2" r="1.2" fill="#FFFFFF" />
        </svg>
      );

    case "logout":
      return (
        <svg {...props}>
          <path d="M10 4.5H5.8C4.8 4.5 4 5.3 4 6.3V17.7C4 18.7 4.8 19.5 5.8 19.5H10" stroke="#64748B" strokeWidth="2.1" strokeLinecap="round" />
          <path d="M15.5 8.5L19.5 12L15.5 15.5M19 12H9.5" stroke="#EF4444" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    default:
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="7.5" fill="#CBD5E1" />
          <circle cx="12" cy="12" r="3.2" fill="#2563EB" />
        </svg>
      );
  }
}
