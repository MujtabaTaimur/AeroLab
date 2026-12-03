const RAD = Math.PI / 180;

export function relativeAir(v, windSpeed, windFrom, heading) {
  const a = (windFrom - heading) * RAD;
  const head = windSpeed * Math.cos(a);
  const cross = windSpeed * Math.sin(a);
  const along = v + head;
  const speed = Math.hypot(along, cross);
  return { head, cross, along, speed, yaw: Math.atan2(cross, along) / RAD };
}

export const cdaAtYaw = (cda0, yawDeg, k = 0) => cda0 * (1 + k * Math.sin(yawDeg * RAD) ** 2);

export function dragAlong(rho, cda0, air, k = 0) {
  return 0.5 * rho * cdaAtYaw(cda0, air.yaw, k) * air.speed * air.along;
}
