export function PartnerNavIcon({
  id,
  size = 19,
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

    case "credentials":
      return (
        <svg {...props}>
          <circle cx="8.5" cy="11.5" r="4.5" fill="#F59E0B" />
          <circle cx="8.5" cy="11.5" r="1.8" fill="#FEF3C7" />
          <path d="M12.5 11.5H20.5V14.5H18V17H15.5V14.5H12.5" fill="#D97706" />
        </svg>
      );

    case "inventory":
      return (
        <svg {...props}>
          <rect x="3" y="4" width="7.5" height="6.5" rx="1.6" fill="#3B82F6" />
          <rect x="13.5" y="4" width="7.5" height="6.5" rx="1.6" fill="#0EA5E9" />
          <rect x="8.25" y="13.5" width="7.5" height="6.5" rx="1.6" fill="#2563EB" />
          <path d="M6.75 10.5V12.2H17.25V10.5M12 12.2V13.5" stroke="#93C5FD" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case "docs":
      return (
        <svg {...props}>
          <path d="M4 5.5C4 4.4 4.9 3.5 6 3.5H12V20.5H6C4.9 20.5 4 19.6 4 18.5V5.5Z" fill="#6366F1" />
          <path d="M12 3.5H18C19.1 3.5 20 4.4 20 5.5V18.5C20 19.6 19.1 20.5 18 20.5H12V3.5Z" fill="#818CF8" />
          <path d="M6.8 8H9.8M6.8 11.2H9.8M14.2 8H17.2M14.2 11.2H17.2" stroke="#EEF2FF" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );

    case "playground":
      return (
        <svg {...props}>
          <rect x="3" y="4" width="18" height="16" rx="2.6" fill="#7C3AED" />
          <rect x="5" y="7.5" width="14" height="10.5" rx="1.4" fill="#EDE9FE" />
          <path d="M8.5 11.2L6.8 12.8L8.5 14.4M15.5 11.2L17.2 12.8L15.5 14.4M12.8 10.5L11.2 15" stroke="#6D28D9" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case "bookings":
      return (
        <svg {...props}>
          <rect x="3" y="6" width="18" height="12" rx="2.2" fill="#EC4899" />
          <circle cx="3" cy="12" r="2.2" fill="#FFFFFF" />
          <circle cx="21" cy="12" r="2.2" fill="#FFFFFF" />
          <line x1="9" y1="7.5" x2="9" y2="16.5" stroke="#FBCFE8" strokeWidth="1.4" strokeDasharray="2 2" />
          <rect x="11.5" y="9.8" width="6.5" height="2" rx="1" fill="#FDE047" />
          <rect x="11.5" y="13.2" width="4.5" height="1.8" rx="0.9" fill="#FCE7F3" />
        </svg>
      );

    case "webhooks":
      return (
        <svg {...props}>
          <circle cx="7" cy="16.5" r="3.2" fill="#0891B2" />
          <circle cx="17" cy="16.5" r="3.2" fill="#06B6D4" />
          <circle cx="12" cy="6.8" r="3.2" fill="#0EA5E9" />
          <path d="M9.5 14.2L12 9.8L14.5 14.2M10.2 16.5H13.8" stroke="#0284C7" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case "usage":
      return (
        <svg {...props}>
          <rect x="3.5" y="4" width="17" height="16" rx="2.4" fill="#F3F4F6" stroke="#CBD5E1" strokeWidth="1.2" />
          <rect x="6.5" y="12.5" width="2.6" height="5" rx="0.8" fill="#10B981" />
          <rect x="10.7" y="9.2" width="2.6" height="8.3" rx="0.8" fill="#3B82F6" />
          <rect x="14.9" y="6.8" width="2.6" height="10.7" rx="0.8" fill="#F59E0B" />
        </svg>
      );

    case "integration-status":
      return (
        <svg {...props}>
          <path d="M12 2.8L4.5 6V11.8C4.5 16.4 7.7 20.4 12 21.6C16.3 20.4 19.5 16.4 19.5 11.8V6L12 2.8Z" fill="#2563EB" />
          <path d="M12 4.6L6.2 7.1V11.8C6.2 15.3 8.7 18.4 12 19.5C15.3 18.4 17.8 15.3 17.8 11.8V7.1L12 4.6Z" fill="#60A5FA" />
          <path d="M9.1 12.1L11.1 14.1L15.1 9.8" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case "team":
      return (
        <svg {...props}>
          <circle cx="9.5" cy="8.5" r="3.4" fill="#3B82F6" />
          <path d="M3.8 19.5C3.8 16.2 6.3 14.2 9.5 14.2C12.7 14.2 15.2 16.2 15.2 19.5" fill="#60A5FA" />
          <circle cx="16.5" cy="9.5" r="2.6" fill="#0EA5E9" />
          <path d="M14.5 19.5C14.8 17 16.4 15.4 18.6 15.4C19.8 15.4 20.8 16 21.2 17V19.5H14.5Z" fill="#38BDF8" />
        </svg>
      );

    case "support":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="8.5" fill="#F97316" />
          <circle cx="12" cy="12" r="4" fill="#FFFFFF" />
          <path d="M12 3.5V8M12 16V20.5M3.5 12H8M16 12H20.5" stroke="#FED7AA" strokeWidth="2.2" />
        </svg>
      );

    case "settings":
    default:
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="7.5" fill="#6366F1" />
          <path d="M12 2.5V5M12 19V21.5M2.5 12H5M19 12H21.5M5.3 5.3L7.1 7.1M16.9 16.9L18.7 18.7M18.7 5.3L16.9 7.1M7.1 16.9L5.3 18.7" stroke="#4F46E5" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="12" cy="12" r="3.2" fill="#E0E7FF" />
        </svg>
      );
  }
}
