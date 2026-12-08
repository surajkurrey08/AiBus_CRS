export interface OwnerConnection {
  id: string;
  ownerProfileId: string;
  operatorId: string;
  operatorName?: string;
  operator?: { company: string; email: string; phone?: string; address?: string; status: string };
  status: string;
  revision: number;
  accessEnabled?: boolean;
  connectionPermissions?: string[];
  lastActivityAt?: string;
  revokedAt?: string;
  vehicleIds: string[];
  message: string;
  expiresAt?: string;
  owner?: {
    name: string;
    companyName?: string;
    email: string;
    phone?: string;
    status: string;
    verificationStatus: string;
  };
  vehicles?: {
    id: string;
    registration: string;
    name: string;
    capacity: number;
    approvalStatus: string;
    connectionId?: string;
    releasePending?: boolean;
  }[];
}
export interface OwnerConnectionOverview {
  operators: { id: string; name: string; address: string }[];
  connections: OwnerConnection[];
  vehicles: {
    id: string;
    registration: string;
    name: string;
    operatorId: string | null;
    approvalStatus: string;
    connectionId?: string;
    releasePending?: boolean;
  }[];
  confirmations: {
    id: string;
    operatorId: string;
    operatorName: string;
    payload: {
      registrationNumber: string;
      make: string;
      model: string;
      seatingCapacity: number;
    };
  }[];
}
