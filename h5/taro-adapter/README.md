# Taro 4 WeChat Mini-Program Same-Source Adapter

This directory documents and configures the **same-source reuse layer** for packaging `rider-candidate-h5` as a WeChat Mini-Program via Taro 4 (`@tarojs/taro`, MIT):

- **100% Shared Modules (`src/api/`, `src/state/`, `src/platform/types.ts`)**: All Contract v1 REST schemas, `X-Session-Token` auth, 7-slot progress tracking, consent version/timestamp transmission, offline queue/recovery, and PIPL privacy self-service calls have zero direct DOM dependency.
- **Swappable Platform Adapter (`src/platform/taroAdapter.ts`)**: Bridges `localStorage` → `Taro.setStorageSync`, `navigator.onLine` → `Taro.onNetworkStatusChange`, `tel:` → `Taro.makePhoneCall`, map navigation → `Taro.openLocation`, and JSON copy export → clipboard/file API.
- **Mini-Program Certification & Publishing**: Per Task 2/5 scope (`小程序认证与上架由发单方负责`), `project.config.json` ships with `touristappid`; replace with the buyer's verified WeChat AppID before publishing.
