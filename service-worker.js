var CACHE_NAME="beshte-yangu-shell-v3";
var APP_SHELL=["./","./index.html","./rider.html","./style.css","./script.js","./manifest.webmanifest","./app-icon-192.png","./app-icon-512.png","./firebase-config.js"];
var riderMessaging=null;

try{
importScripts("./firebase-config.js","https://www.gstatic.com/firebasejs/10.13.2/firebase-app-compat.js","https://www.gstatic.com/firebasejs/10.13.2/firebase-messaging-compat.js");
if(!firebase.apps.length)firebase.initializeApp(FIREBASE_CONFIG);
riderMessaging=firebase.messaging();
riderMessaging.onBackgroundMessage(function(payload){
var data=payload.data||{};
var orderId=String(data.order_id||"");
return self.registration.showNotification(data.title||"New delivery order",{
body:data.body||"A new order is waiting for you.",
icon:"./app-icon-512.png",
tag:orderId?"new-order-"+orderId:"new-order",
data:{url:"./rider.html",orderId:orderId}
});
});
}catch(error){
console.error("Could not initialize background order notifications:",error);
}

self.addEventListener("install",function(event){
event.waitUntil(caches.open(CACHE_NAME).then(function(cache){return cache.addAll(APP_SHELL)}).then(function(){return self.skipWaiting()}));
});

self.addEventListener("activate",function(event){
event.waitUntil(caches.keys().then(function(names){
return Promise.all(names.filter(function(name){return name.indexOf("beshte-yangu-shell-")===0&&name!==CACHE_NAME}).map(function(name){return caches.delete(name)}));
}).then(function(){return self.clients.claim()}));
});

self.addEventListener("fetch",function(event){
var request=event.request;
if(request.method!=="GET")return;
var url=new URL(request.url);
if(url.origin!==self.location.origin)return;
event.respondWith(fetch(request).then(function(response){
if(!response.ok)return response;
return caches.open(CACHE_NAME).then(function(cache){return cache.put(request,response.clone())}).then(function(){return response});
}).catch(function(){
return caches.match(request).then(function(cached){
if(cached)return cached;
if(request.mode==="navigate")return caches.match("./index.html");
return Response.error();
});
}));
});

self.addEventListener("notificationclick",function(event){
event.notification.close();
var targetUrl=new URL(event.notification.data&&event.notification.data.url||"./rider.html",self.location.origin).href;
event.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(function(windowClients){
for(var i=0;i<windowClients.length;i++){
var client=windowClients[i];
if(new URL(client.url).origin===self.location.origin){
return client.navigate(targetUrl).then(function(){return client.focus()});
}
}
return clients.openWindow(targetUrl);
}));
});
