var CACHE_NAME="beshte-yangu-shell-v2";
var APP_SHELL=["./","./index.html","./rider.html","./style.css","./script.js","./manifest.webmanifest","./app-icon-192.png","./app-icon-512.png"];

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
