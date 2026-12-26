/**
 * Taro 4 App Configuration (WeChat Mini-Program 同源路由配置).
 * Pages map 1:1 to H5 views: Consent -> Chat -> Booking Result -> Privacy Center.
 */
export default {
  pages: [
    'pages/consent/index',
    'pages/chat/index',
    'pages/booking/index',
    'pages/privacy/index',
  ],
  window: {
    backgroundTextStyle: 'light',
    navigationBarBackgroundColor: '#0F4C81',
    navigationBarTitleText: '骑手招聘 AI 助手',
    navigationBarTextStyle: 'white',
  },
};
