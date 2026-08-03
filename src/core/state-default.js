// ============================================================
// STATE — single source of truth + causal rules
// Objects never talk to each other directly; they read derived
// state from here. This is the causal graph of the room.
// ============================================================

export function initialState() {
  return {
    time: 'day',                    // 'day' | 'night'
    strip:    { on: false },        // power strip feeds PC, Monitor, Lamp
    lamp:     { on: false },        // lamp's own switch
    monitorSwitch: true,            // monitor's own power button
    pc:       { power: 'OFF', sleeping: false },   // ADR-29: sleeping = cờ cạnh power enum (enum nguyên — app.js hint map giữ)
    router:   { on: false },
    ethernet: { plugged: true },
    wifi:     { on: false, ssid: null },   // ADR-27: WLAN adapter của PC (default OFF — causal cũ giữ nguyên)
    window:   { open: false },
    ac:       { on: false },        // Mitsubishi AC (own wall circuit)
    fan:      { on: false },        // green ceiling fan
    ledbar:   { on: false },        // LED bar above the bed (ambient)
    ledbar2:  { on: false },        // LED bar above the desk (task light)
    wardrobe: { open: false },
    toybox:   { open: false },
    phone:    { screenOn: false },
    notifications: [],
    // FILESYSTEM CÂY THẬT (P3): entry = {name, type:'file'|'folder', content?, children?, mtime}
    // Path chuẩn: 'Desktop', 'Documents/Sub'… Desktop là folder THẬT (icon desktop đọc từ đây).
    fs: {
      // Desktop mặc định của Windows: chỉ shortcut hệ thống + shortcut người dùng hợp lý.
      // 'shortcut:true' + 'target' → openEntry resolve tới đích thật (không nhân bản dữ liệu).
      // Desktop = NGUỒN DUY NHẤT cho cả icon desktop lẫn Explorer\Desktop.
      // This PC + Recycle Bin là shortcut hệ thống (system:true → không xoá/đổi tên được),
      // nằm THẬT trong fs nên hai bên không thể lệch nhau.
      'Desktop': { type: 'folder', children: [
        { name: 'This PC', type: 'file', shortcut: true, system: true, target: 'This PC', content: '' },
        { name: 'Recycle Bin', type: 'file', shortcut: true, system: true, target: 'Trash', content: '' },
        { name: 'Microsoft Edge', type: 'file', shortcut: true, target: 'app:edge', content: '' },
        { name: 'Documents', type: 'file', shortcut: true, target: 'Documents', content: '' },
      ] },
      'Documents': { type: 'folder', children: [
        { name: 'Custom Office Templates', type: 'folder', children: [] },
        { name: 'notes.txt', type: 'file', content: 'Ghi chú:\n- Bật ổ điện trước khi bật PC.\n- Router tắt thì cả phòng mất mạng.\n- Rút dây Ethernet: chỉ PC mất mạng, điện thoại vẫn có Wi-Fi.' },
        { name: 'Room Setup Guide.pdf', type: 'file', size: 486000, content:
          'Interactive Room — Setup Guide\n\n1. Power\n   The wall socket feeds the power strip. Everything in the room hangs off it:\n   PC, monitor and desk lamp all lose power when the strip is switched off.\n\n2. Network\n   Router -> Ethernet cable -> PC. Unplug the cable and only the PC drops offline;\n   the phone stays connected over Wi-Fi.\n\n3. Waking the machine\n   Press the power button on the tower, then click the monitor to zoom in.\n\n4. Troubleshooting\n   No picture ......... check the monitor power LED\n   No internet ........ check the router and the Ethernet cable\n   Nothing responds ... check the power strip switch first\n' },
        { name: 'project.txt', type: 'file', content: 'PROJECT: Interactive 3D Room\n\nMục tiêu: căn phòng là một hệ thống có trạng thái,\nkhông phải một cảnh 3D tĩnh.\n\nTODO:\n[x] Power dependency\n[x] Network dependency\n[ ] Thêm máy in (ngoài scope MVP)' },
      ] },
      'Downloads': { type: 'folder', children: [] },
      'Music': { type: 'folder', children: [] },
      'Videos': { type: 'folder', children: [
        { name: 'Captures', type: 'folder', children: [] },
      ] },
      'Pictures': { type: 'folder', children: [
        { name: 'Camera Roll', type: 'folder', children: [] },
        { name: 'Saved Pictures', type: 'folder', children: [] },
        { name: 'Screenshots', type: 'folder', children: [] },
        { name: 'window-view.png', type: 'file', size: 2646000, content: '(ảnh chụp khung cảnh ngoài cửa sổ)' },
        { name: 'sunset-beach.jpg', type: 'file', size: 1842000, content: '(hoàng hôn trên biển)' },
        { name: 'mountain-lake.jpg', type: 'file', size: 3145000, content: '(hồ trên núi mùa thu)' },
        { name: 'city-night.png', type: 'file', size: 4508000, content: '(thành phố về đêm)' },
        { name: 'forest-path.jpg', type: 'file', size: 2271000, content: '(lối mòn trong rừng thông)' },
        { name: 'desert-dunes.png', type: 'file', size: 3670000, content: '(đồi cát sa mạc lúc bình minh)' },
      ] },
      'OneDrive': { type: 'folder', children: [
        { name: 'Documents', type: 'folder', children: [] },
        { name: 'Pictures', type: 'folder', children: [] },
      ] },
      'Trash': { type: 'folder', children: [] },
      'D:': { type: 'folder', children: [
        { name: 'Backups', type: 'folder', children: [] },
        { name: 'Media', type: 'folder', children: [] },
        { name: 'Projects', type: 'folder', children: [] },
      ] },
    },
  };
}
