export function ownerPhotoSources(vehicle: any): string[] {
  return (vehicle.images || [])
    .filter((image: unknown) => typeof image === "string")
    .map((image: string) =>
      /^[a-f\d-]{36}\.(jpg|png|webp)$/.test(image)
        ? `/api/v1/owner/vehicles/${vehicle._id}/photos/${image}`
        : image,
    );
}
