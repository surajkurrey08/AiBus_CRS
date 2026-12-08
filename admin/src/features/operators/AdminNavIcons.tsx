export function AdminNavIcon({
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
    case "overview":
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

    case "city-catalog":
    case "City Master":
      return (
        <svg {...props}>
          <rect x="3" y="8" width="7.5" height="12.5" rx="1.4" fill="#3B82F6" />
          <rect x="11.5" y="3.5" width="9.5" height="17" rx="1.6" fill="#0EA5E9" />
          <rect x="5" y="10.5" width="2" height="2" rx="0.4" fill="#DBEAFE" />
          <rect x="5" y="14" width="2" height="2" rx="0.4" fill="#DBEAFE" />
          <rect x="13.8" y="6.5" width="2" height="2" rx="0.4" fill="#E0F2FE" />
          <rect x="17" y="6.5" width="2" height="2" rx="0.4" fill="#E0F2FE" />
          <rect x="13.8" y="10" width="2" height="2" rx="0.4" fill="#E0F2FE" />
          <rect x="17" y="10" width="2" height="2" rx="0.4" fill="#E0F2FE" />
          <rect x="15" y="14.5" width="2.5" height="6" rx="0.5" fill="#FDE047" />
        </svg>
      );

    case "operators":
    case "Operator":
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

    case "Owners & Compliance":
    case "owners":
      return (
        <svg {...props}>
          <path d="M12 2.8L4.5 6V11.8C4.5 16.4 7.7 20.4 12 21.6C16.3 20.4 19.5 16.4 19.5 11.8V6L12 2.8Z" fill="#2563EB" />
          <path d="M12 4.6L6.2 7.1V11.8C6.2 15.3 8.7 18.4 12 19.5C15.3 18.4 17.8 15.3 17.8 11.8V7.1L12 4.6Z" fill="#60A5FA" />
          <path d="M9.1 12.1L11.1 14.1L15.1 9.8" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case "vehicle-documents":
      return (
        <svg {...props}>
          <path d="M3 6.5C3 5.4 3.9 4.5 5 4.5H9.6L11.4 6.5H19C20.1 6.5 21 7.4 21 8.5V18C21 19.1 20.1 20 19 20H5C3.9 20 3 19.1 3 18V6.5Z" fill="#60A5FA" />
          <rect x="6.5" y="10" width="11" height="6.8" rx="1.2" fill="#EFF6FF" />
          <path d="M8.5 13H15.5M8.5 15.2H13" stroke="#2563EB" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );

    case "Operations & Partners":
    case "monitor":
      return (
        <svg {...props}>
          <rect x="3.5" y="4.5" width="17" height="16" rx="2.5" fill="#E0F2FE" />
          <path d="M3.5 7C3.5 5.62 4.62 4.5 6 4.5H18C19.38 4.5 20.5 5.62 20.5 7V9.5H3.5V7Z" fill="#0284C7" />
          <circle cx="12" cy="14.8" r="3.8" fill="#38BDF8" />
          <path d="M12 13V15L13.5 16" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );

    case "api-partners":
      return (
        <svg {...props}>
          <rect x="3" y="6" width="8.5" height="14.5" rx="1.6" fill="#6366F1" />
          <rect x="12.5" y="3.5" width="8.5" height="17" rx="1.6" fill="#8B5CF6" />
          <circle cx="7.2" cy="10.5" r="1.4" fill="#E0E7FF" />
          <circle cx="16.8" cy="9" r="1.4" fill="#EDE9FE" />
          <circle cx="16.8" cy="14" r="1.4" fill="#FDE047" />
        </svg>
      );

    case "agencies":
      return (
        <svg {...props}>
          <circle cx="9" cy="8.5" r="3" fill="#4F46E5" />
          <path d="M3.8 18.2C4.4 15.1 6.4 13.6 9 13.6C11.6 13.6 13.6 15.1 14.2 18.2" fill="#818CF8" />
          <circle cx="16" cy="9.8" r="2.3" fill="#0EA5E9" />
          <path d="M14.2 18.2H20.2C19.8 15.7 18.2 14.3 16 14.3" fill="#38BDF8" />
        </svg>
      );

    case "bookings":
    case "Bookings":
      return (
        <svg {...props}>
          <path d="M3 8.2C3 7.1 3.9 6.2 5 6.2H19C20.1 6.2 21 7.1 21 8.2V10.1C19.9 10.1 19 11 19 12.1C19 13.2 19.9 14.1 21 14.1V16C21 17.1 20.1 18 19 18H5C3.9 18 3 17.1 3 16V14.1C4.1 14.1 5 13.2 5 12.1C5 11 4.1 10.1 3 10.1V8.2Z" fill="#EC4899" />
          <path d="M9.5 6.5V17.7" stroke="#FCE7F3" strokeWidth="1.5" strokeDasharray="2 2" />
          <circle cx="15" cy="12" r="2.2" fill="#FDE047" />
        </svg>
      );

    case "Finance & Reports":
    case "finance":
      return (
        <svg {...props}>
          <rect x="3" y="5.5" width="18" height="13.5" rx="2.8" fill="#10B981" />
          <path d="M3 8.5C3 6.84 4.34 5.5 6 5.5H18C19.66 5.5 21 6.84 21 8.5V9.8H3V8.5Z" fill="#059669" />
          <rect x="14.2" y="11.4" width="6.8" height="4.2" rx="1.2" fill="#A7F3D0" />
          <circle cx="16.4" cy="13.5" r="1" fill="#065F46" />
        </svg>
      );

    case "reports":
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

    case "Admin & Settings":
    case "settings":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="7.5" fill="#6366F1" />
          <circle cx="12" cy="12" r="3.2" fill="#E0E7FF" />
          <path d="M12 2.5V5M12 19V21.5M2.5 12H5M19 12H21.5M5.3 5.3L7.1 7.1M16.9 16.9L18.7 18.7M18.7 5.3L16.9 7.1M7.1 16.9L5.3 18.7" stroke="#4F46E5" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case "audit":
      return (
        <svg {...props}>
          <rect x="4" y="3.5" width="13.5" height="17" rx="2.2" fill="#93C5FD" />
          <rect x="6.5" y="2.2" width="8.5" height="3.2" rx="1.2" fill="#2563EB" />
          <path d="M7.2 10.5L9.5 12.8L14 8.2" stroke="#1D4ED8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M7.2 15.8H12.5" stroke="#1E40AF" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case "users":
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
