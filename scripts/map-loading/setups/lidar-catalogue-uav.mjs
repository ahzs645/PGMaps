// The LiDAR catalogue's UAV orthophotos (`pgmaps-uav://` tiles read from the flights' COGs in a worker),
// over the Chilako River flight west of Prince George.
//   --url 'http://127.0.0.1:42331/dev/lidar/catalogue/'
//   --layer lidar-catalogue-uav --host imagery-uav-bc.s3.amazonaws.com
//   --center -122.9697,53.8322 --zoom 16
// The UAV catalogue is read once when the page opens; the layer mounts when it has arrived.
export async function setup({ page }) {
  await page.getByRole('list', { name: 'Nearest UAV flights' }).waitFor({ timeout: 300_000 })
  await page.getByRole('button', { name: /Show orthophotos/, pressed: true }).waitFor()
}
