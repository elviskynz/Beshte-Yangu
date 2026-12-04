var ITEMS=[
{id:"send",ic:"📦",cat:"Send parcel",name:"Send a parcel",note:"Have a rider collect and deliver it safely",items:[]},
{id:"receive",ic:"📥",cat:"Receive parcel",name:"Receive a parcel",note:"Collect a parcel and bring it to your door",items:[]},
{id:"errand",ic:"🛵",cat:"Errands",name:"Run an errand",note:"Tell us what you need done",items:[]}
];
var cart={},cat="all",order=null,orderChannel=null,riderLocationChannel=null,riderUser=null,riderProfile=null,riderChannel=null,customPickupMode=false,selectedService=null;
var locationWatch=null,customerLocation=null,locationSharing=false;
var riderLocationWatch=null,riderLocationOrderId=null,riderLocationGeneration=0,riderLocationData=null,riderLocationFreshnessTimer=null,riderLocationSavedOnce=false;
var locationMap=null,locationMarker=null,mapPickerTarget=null,selectedMapPoint=null,lastLocationSearchAt=0,locationSearchGeneration=0;
var customerAuthMode="signin",customerPasswordRecoveryActive=false,riderPasswordRecoveryActive=false,pendingPwaInstall=null,currentDeliveryQuote=null,deliveryQuoteTimer=null,deliveryQuoteGeneration=0;
var customerOrderHistoryUserId=null,customerOrderHistoryLoaded=false,customerOrderHistoryRequest=0;
var SUPABASE_URL="https://bsidtqkdotitywdppyny.supabase.co";
var SUPABASE_PUBLISHABLE_KEY="sb_publishable_A1nPFqaa8ecHJ90K6mIObQ_LDzP92mU";
var supabaseClient=window.supabase?window.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{auth:{detectSessionInUrl:Boolean(document.getElementById("customerAuthForm"))}}):null;
var riderClient=window.supabase?window.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{auth:{storageKey:"beshte-rider-auth",persistSession:true,autoRefreshToken:true,detectSessionInUrl:Boolean(document.getElementById("riderLoginForm"))}}):null;
var locationWriteWarning=false;
function $(i){return document.getElementById(i)}
function kes(n){return "KES "+n.toLocaleString("en-KE")}
function toast(m){var t=$("toast");t.textContent=m;t.style.display="block";clearTimeout(t._h);t._h=setTimeout(function(){t.style.display="none"},2600)}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
function locationPinFromText(value){
var match=String(value||"").match(/Location pin:\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/i);
if(!match)return null;
var latitude=Number(match[1]),longitude=Number(match[2]);
if(!isFinite(latitude)||latitude < -90||latitude > 90||!isFinite(longitude)||longitude < -180||longitude > 180)return null;
return{latitude:latitude,longitude:longitude};
}
function locationMapLink(value,label){
var pin=locationPinFromText(value);
if(!pin)return "";
var coordinates=pin.latitude+","+pin.longitude;
return'<a target="_blank" rel="noopener noreferrer" href="https://maps.google.com/?q='+encodeURIComponent(coordinates)+'">'+esc(label)+'</a>';
}
function setSelectedMapPoint(point){
locationSearchGeneration++;
selectedMapPoint={latitude:point.lat,longitude:point.lng};
if(!locationMarker){
locationMarker=window.L.marker(point,{draggable:true}).addTo(locationMap);
locationMarker.on("dragend",function(event){setSelectedMapPoint(event.target.getLatLng())});
}else locationMarker.setLatLng(point);
$("mapPickerStatus").textContent="Selected pin: "+point.lat.toFixed(6)+", "+point.lng.toFixed(6);
$("saveMapLocation").disabled=false;
}
function openLocationMap(fieldId,focusSearch){
if(["customPickupLocation","cl","rqPickup","rqDestination"].indexOf(fieldId)<0)return;
var field=$(fieldId);
if(!field)return;
locationSearchGeneration++;
mapPickerTarget=fieldId;selectedMapPoint=null;
$("locationSearchQuery").value="";
$("mapPicker").hidden=false;
$("saveMapLocation").disabled=true;
$("mapPickerStatus").textContent="Tap the map to place a pin, or drag the pin to adjust it.";
if(!window.L){
$("mapPickerStatus").textContent="The map could not load. Check your internet connection and try again.";
return;
}
try{
if(!locationMap){
locationMap=window.L.map("locationMap").setView([-1.0333,37.0693],13);
window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{
maxZoom:19,
attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>'
}).addTo(locationMap);
locationMap.on("click",function(event){setSelectedMapPoint(event.latlng)});
}
var existingPin=locationPinFromText(field.value);
if(existingPin){
var point={lat:existingPin.latitude,lng:existingPin.longitude};
locationMap.setView(point,16);setSelectedMapPoint(point);
}else{
locationMap.setView([-1.0333,37.0693],13);
if(locationMarker){locationMap.removeLayer(locationMarker);locationMarker=null}
}
setTimeout(function(){locationMap.invalidateSize()},100);
if(focusSearch)setTimeout(function(){$("locationSearchQuery").focus()},150);
}catch(error){
console.error("Could not open the location map:",error);
$("mapPickerStatus").textContent="The map could not load. Check your internet connection and try again.";
}
}
async function searchMapLocation(event){
event.preventDefault();
var generation=++locationSearchGeneration,target=mapPickerTarget;
var query=$("locationSearchQuery").value.trim();
if(query.length<3){$("mapPickerStatus").textContent="Enter at least 3 characters to search.";return}
if(!locationMap){$("mapPickerStatus").textContent="The map has not loaded yet. Check your internet connection and try again.";return}
if(Date.now()-lastLocationSearchAt<1100){$("mapPickerStatus").textContent="Please wait a moment before searching again.";return}
var button=$("locationSearchButton");
button.disabled=true;
lastLocationSearchAt=Date.now();
$("mapPickerStatus").textContent="Searching OpenStreetMap…";
try{
var url="https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=ke&q="+encodeURIComponent(query);
var response=await fetch(url,{headers:{"Accept":"application/json"},referrerPolicy:"strict-origin-when-cross-origin"});
if(!response.ok)throw new Error("Place search returned HTTP "+response.status+".");
var results=await response.json();
if(generation!==locationSearchGeneration||$("mapPicker").hidden||mapPickerTarget!==target)return;
if(!Array.isArray(results)||!results.length){$("mapPickerStatus").textContent="No matching places found. Try a nearby landmark or area.";return}
var latitude=Number(results[0].lat),longitude=Number(results[0].lon);
if(!isFinite(latitude)||latitude < -90||latitude > 90||!isFinite(longitude)||longitude < -180||longitude > 180)throw new Error("The place search returned invalid coordinates.");
var point={lat:latitude,lng:longitude};
locationMap.setView(point,17);
setSelectedMapPoint(point);
$("mapPickerStatus").textContent="Found "+String(results[0].display_name||query)+". Drag the pin to the exact spot if needed.";
}catch(error){
console.error("Could not search for a map location:",error);
$("mapPickerStatus").textContent="Could not search for that place. Check your connection or try another landmark.";
}finally{
button.disabled=false;
}
}
function useCurrentLocationOnMap(){
if(!navigator.geolocation){$("mapPickerStatus").textContent="This browser does not support location access.";return}
if(!locationMap){$("mapPickerStatus").textContent="The map has not loaded yet. Check your internet connection and try again.";return}
var generation=++locationSearchGeneration,target=mapPickerTarget;
$("mapPickerStatus").textContent="Finding your current location…";
navigator.geolocation.getCurrentPosition(function(position){
if(generation!==locationSearchGeneration||$("mapPicker").hidden||mapPickerTarget!==target)return;
var point={lat:position.coords.latitude,lng:position.coords.longitude};
locationMap.setView(point,17);setSelectedMapPoint(point);
},function(error){
if(generation!==locationSearchGeneration||$("mapPicker").hidden||mapPickerTarget!==target)return;
$("mapPickerStatus").textContent=error.code===1?"Location permission was denied.":"Could not find your current location. You can still tap the map to choose a pin.";
},{enableHighAccuracy:true,maximumAge:10000,timeout:15000});
}
function saveSelectedMapLocation(){
if(!mapPickerTarget||!selectedMapPoint)return;
var field=$(mapPickerTarget);
var oldText=field.value.trim().replace(/\s*\|\s*Location pin:\s*-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?/i,"").trim();
var pinText="Location pin: "+selectedMapPoint.latitude.toFixed(6)+", "+selectedMapPoint.longitude.toFixed(6);
field.value=oldText?(oldText+" | "+pinText):pinText;
field.dispatchEvent(new Event("input",{bubbles:true}));
closeLocationMap();
}
function closeLocationMap(){
locationSearchGeneration++;
$("mapPicker").hidden=true;
mapPickerTarget=null;
selectedMapPoint=null;
}

function renderTabs(){$("tabs").innerHTML=""}
function renderVendors(){var h='<div class="service-grid">';
ITEMS.forEach(function(v){
h+='<button class="service-card" type="button" data-service="'+v.id+'"><span class="service-icon">'+v.ic+'</span><span class="service-copy"><b>'+v.name+'</b><small>'+v.note+'</small></span><span class="service-arrow" aria-hidden="true">›</span></button>';
});
h+="</div>";$("vendors").innerHTML=h}
function find(k){var p=k.split(":"),v=ITEMS.filter(function(x){return x.id===p[0]})[0];return{v:v,n:v.items[p[1]][0],p:v.items[p[1]][1]}}
function count(){var c=0;for(var k in cart)c+=cart[k];$("cc").textContent=c;return c}
function sub(){var s=0;for(var k in cart)s+=find(k).p*cart[k];return s}
function cartShops(){var names=[];Object.keys(cart).forEach(function(k){var name=find(k).v.name;if(names.indexOf(name)<0)names.push(name)});return names}

function locationPanel(){
if(order&&order.status==="cancelled")return '<div class="location-card"><div><b>Location sharing stopped</b><small>Live location sharing ended when this order was cancelled.</small></div></div>';
var status=locationSharing?"Sharing live":"Not shared";
var detail=customerLocation?(order?customerLocation.lat.toFixed(5)+", "+customerLocation.lng.toFixed(5):"Location saved here; it will sync after checkout."):("Your exact location is only shared with the rider.");
var h='<div class="location-card"><div><b><span class="live-dot '+(locationSharing?"on":"")+'"></span>'+status+'</b><small id="locationDetail">'+detail+'</small></div><div class="location-actions">'+
(locationSharing?'<button class="location-btn stop" id="stopLocation">Stop</button>':'<button class="location-btn" id="shareLocation">Share live location</button>');
if(customerLocation)h+='<button class="location-btn send" id="sendLocation">Share location link</button>';
return h+'</div></div>';
}
function startLocationShare(){
if(!navigator.geolocation){toast("Location is not supported by this browser.");return}
if(locationSharing){sendLocationToRider();return}
locationSharing=true;
updateLocationUI();
locationWatch=navigator.geolocation.watchPosition(function(pos){
customerLocation={lat:pos.coords.latitude,lng:pos.coords.longitude,accuracy:pos.coords.accuracy,updated:Date.now()};
if(order)order.location=customerLocation;
updateLocationUI();
saveCustomerLocation();
},function(error){
locationSharing=false;
if(locationWatch!==null){navigator.geolocation.clearWatch(locationWatch);locationWatch=null}
var message=error.code===1?"Location permission was denied.":error.code===3?"Could not get your location in time.":"Could not find your location.";
toast(message);updateLocationUI();saveCustomerLocation();
},{enableHighAccuracy:true,maximumAge:10000,timeout:15000});
}
function stopLocationShare(){
locationSharing=false;
if(locationWatch!==null){navigator.geolocation.clearWatch(locationWatch);locationWatch=null}
toast("Live location sharing stopped.");updateLocationUI();saveCustomerLocation();
}
function updateLocationUI(){
var track=$("trackLocation");if(track)track.innerHTML=locationPanel();
var cartLocation=document.getElementById("cartLocation");if(cartLocation)cartLocation.innerHTML=locationPanel();
var detail=document.querySelectorAll("#locationDetail");
var text=customerLocation?(order?customerLocation.lat.toFixed(5)+", "+customerLocation.lng.toFixed(5):"Location saved here; it will sync after checkout."):("Your exact location is only shared with the rider.");
detail.forEach(function(el){el.textContent=text});
}
async function saveCustomerLocation(){
if(!supabaseClient||view!=="done"||!order||!order.id||!customerLocation)return;
try{
var result=await supabaseClient.from("delivery_locations").upsert({
order_id:order.id,
latitude:customerLocation.lat,
longitude:customerLocation.lng,
accuracy_m:customerLocation.accuracy,
is_sharing:locationSharing
},{onConflict:"order_id"});
if(result.error){
console.error("Could not save live location:",result.error);
if(!locationWriteWarning){toast("Live location could not sync. Check Supabase setup.");locationWriteWarning=true}
return;
}
locationWriteWarning=false;
}catch(error){
console.error("Could not save live location:",error);
if(!locationWriteWarning){toast("Live location could not sync. Check your connection.");locationWriteWarning=true}
}
}
function sendLocationToRider(){
if(!customerLocation){toast("Share your live location first.");return}
var lat=customerLocation.lat,lng=customerLocation.lng;
var maps="https://maps.google.com/?q="+lat+","+lng;
var text="My location for order "+(order?("#"+order.id):"")+" is "+maps;
if(navigator.share){
navigator.share({title:"My delivery location",text:text}).catch(function(){});
}else{
window.open("https://wa.me/254735198313?text="+encodeURIComponent(text),"_blank","noopener");
}
}

function add(k){customPickupMode=false;cart[k]=(cart[k]||0)+1;count();toast("Added "+find(k).n)}
function chooseService(id){
var service=ITEMS.filter(function(v){return v.id===id})[0];
if(!service)return;
selectedService=service;
customPickupMode=false;
cart={};
count();
openDrawer("check");
var details=$("customPickupDetails");
if(details){
details.value=id==="send"?"I need to send a parcel."
:id==="receive"?"I need to receive a parcel."
: "I need help with an errand.";
}
sumUp();
}
function openDrawer(v){$("drawer").classList.add("on");$("shade").classList.add("on");view=v||"cart";drawer()}
function closeDrawer(){$("drawer").classList.remove("on");$("shade").classList.remove("on")}
var view="cart";
function drawer(){
if(view==="cart"){$("dt").textContent="Your cart";var keys=Object.keys(cart);
if(!keys.length){$("db").innerHTML='<p>Your cart is empty. Choose a delivery or errand service to get started.</p><button class="btn dark" id="goshop" style="width:100%;margin-top:8px">Browse services</button>';return}
var h="";keys.forEach(function(k){var f=find(k);h+='<div class="line"><div class="n">'+f.n+'<br><small>'+esc(f.v.name)+" · "+kes(f.p)+'</small></div><div class="q"><button data-m="'+k+'" aria-label="Remove one">−</button><b>'+cart[k]+'</b><button data-p="'+k+'" aria-label="Add one">+</button></div></div>'});
h+='<div class="tot" style="margin-top:10px"><span>Subtotal</span><b>'+kes(sub())+'</b></div><p style="color:var(--mute);font-size:14px">Delivery fee is added at checkout.</p><div id="cartLocation">'+locationPanel()+'</div><button class="btn dark" id="tocheck" style="width:100%">Go to checkout</button><button class="x" id="clr" style="font-size:14px;margin-top:8px;text-decoration:underline">Clear cart</button>';
$("db").innerHTML=h}
else if(view==="check"){$("dt").textContent="Checkout";var h='<label for="cn">Your name</label><input id="cn" autocomplete="name"><label for="cp">Phone (M-Pesa number)</label><input id="cp" type="tel" autocomplete="tel" placeholder="07XX XXX XXX"><div class="custom-pickup-fields"><b>Pickup location</b><p>Choose the exact pickup point on the map. Delivery is calculated by road distance at KES 30 per kilometre.</p><label for="customPickupLocation">Pickup address or landmark</label><input id="customPickupLocation" placeholder="Area, business name, or landmark"><button class="location-btn map-choice" type="button" data-open-map="customPickupLocation">Choose pickup on map</button><label for="customPickupDetails">Parcel or errand details</label><textarea id="customPickupDetails" rows="2" placeholder="Describe the parcel or what you need done."></textarea></div><label for="cl">Destination address or landmark</label><textarea id="cl" rows="2" placeholder="Area and landmark, e.g. near Thika Level 5 Hospital"></textarea><button class="location-btn map-choice" type="button" data-open-map="cl">Choose destination on map</button><div id="cartLocation">'+locationPanel()+'</div><label for="cm">Payment</label><select id="cm"><option>M-Pesa</option><option>Cash</option></select><div id="sum" style="margin-top:12px"></div><p class="sub" id="routeQuoteStatus" role="status" aria-live="polite"></p><p class="err" id="cerr" role="status"></p><button class="btn dark" id="place" style="width:100%">Place order</button>';
$("db").innerHTML=h;sumUp()}
else{$("dt").textContent="Order placed";var orderMessage=order.pay==="Quote required"?"The rider will confirm the pickup price with you before dispatch.":"Road distance "+order.distanceKm.toFixed(2)+" km · delivery "+kes(order.deliveryFee)+" · total "+kes(order.total)+" ("+order.pay+").";$("db").innerHTML='<p><b>Thank you, '+esc(order.name)+'!</b> Your order <b>#'+order.id+'</b> has been made.</p><p>Please await confirmation and a call from the rider.</p><p>'+orderMessage+'</p>'+locationPanel()+'<button class="btn dark" id="seetrack" style="width:100%;margin-top:10px">Track my order</button>'}}
function renderCheckoutSummary(){
var subtotalAmount=sub();
var subtotalLine=Object.keys(cart).length?'<div class="tot"><span>Subtotal</span><span>'+kes(subtotalAmount)+'</span></div>':"";
var pickup=locationPinFromText($("customPickupLocation").value),destination=locationPinFromText($("cl").value);
var matchingQuote=currentDeliveryQuote&&pickup&&destination&&currentDeliveryQuote.pickup.latitude===pickup.latitude&&currentDeliveryQuote.pickup.longitude===pickup.longitude&&currentDeliveryQuote.destination.latitude===destination.latitude&&currentDeliveryQuote.destination.longitude===destination.longitude;
if(matchingQuote){
$("routeQuoteStatus").textContent="Road distance: "+currentDeliveryQuote.distanceKm.toFixed(2)+" km · KES 30/km (one way).";
$("sum").innerHTML=subtotalLine+'<div class="tot"><span>Delivery ('+currentDeliveryQuote.distanceKm.toFixed(2)+' km)</span><span>'+kes(currentDeliveryQuote.deliveryFee)+'</span></div><div class="tot g"><span>Total</span><span>'+kes(subtotalAmount+currentDeliveryQuote.deliveryFee)+'</span></div>';
return;
}
currentDeliveryQuote=null;
if(!pickup||!destination){
$("routeQuoteStatus").textContent="Choose both pickup and destination pins to calculate the road distance.";
$("sum").innerHTML=subtotalLine+'<div class="tot"><span>Delivery</span><span>Choose both pins</span></div>';
}else{
$("routeQuoteStatus").textContent="Calculating road distance…";
$("sum").innerHTML=subtotalLine+'<div class="tot"><span>Delivery</span><span>Calculating…</span></div><div class="tot g"><span>Total</span><span>Calculating…</span></div>';
}
}
async function deliveryErrorMessage(error,fallback){
var response=error&&error.context;
if(response&&typeof response.clone==="function"){
try{
var body=await response.clone().json();
if(body&&typeof body.error==="string"&&body.error)return body.error;
}catch(parseError){}
}
return error&&typeof error.message==="string"&&error.message?error.message:fallback;
}
function sumUp(){
renderCheckoutSummary();
if(deliveryQuoteTimer)clearTimeout(deliveryQuoteTimer);
var pickup=locationPinFromText($("customPickupLocation").value),destination=locationPinFromText($("cl").value);
if(!pickup||!destination){deliveryQuoteGeneration++;return}
if(currentDeliveryQuote&&currentDeliveryQuote.pickup.latitude===pickup.latitude&&currentDeliveryQuote.pickup.longitude===pickup.longitude&&currentDeliveryQuote.destination.latitude===destination.latitude&&currentDeliveryQuote.destination.longitude===destination.longitude){deliveryQuoteGeneration++;return}
var generation=++deliveryQuoteGeneration;
deliveryQuoteTimer=setTimeout(async function(){
try{
await customerUser();
var result=await supabaseClient.functions.invoke("delivery-pricing",{body:{action:"quote",pickup:pickup,destination:destination}});
if(result.error)throw result.error;
if(generation!==deliveryQuoteGeneration)return;
var distanceKm=Number(result.data&&result.data.distance_km),deliveryFee=Number(result.data&&result.data.delivery_fee);
if(!isFinite(distanceKm)||distanceKm<=0||!Number.isInteger(deliveryFee)||deliveryFee<0)throw new Error("The routing service returned an invalid quote.");
currentDeliveryQuote={pickup:pickup,destination:destination,distanceKm:distanceKm,deliveryFee:deliveryFee};
renderCheckoutSummary();
}catch(error){
if(generation!==deliveryQuoteGeneration)return;
console.error("Could not calculate delivery distance:",error);
currentDeliveryQuote=null;
$("routeQuoteStatus").textContent=await deliveryErrorMessage(error,"Could not calculate the road route. Check the pins and connection, then try again.");
$("sum").innerHTML=(Object.keys(cart).length?'<div class="tot"><span>Subtotal</span><span>'+kes(sub())+'</span></div>':"")+'<div class="tot"><span>Delivery</span><span>Unavailable</span></div>';
}
},450);
}

function kenyaWhatsAppNumber(value){
var digits=String(value).replace(/\D/g,"");
if(digits.charAt(0)==="0")digits="254"+digits.slice(1);
return digits;
}
function whatsAppUrl(phone,message){
return "https://wa.me/"+kenyaWhatsAppNumber(phone)+"?text="+encodeURIComponent(message);
}
function openWhatsApp(phone,message){
window.open(whatsAppUrl(phone,message),"_blank","noopener,noreferrer");
}
function setCustomerAuthMode(mode){
customerAuthMode=mode;
$("accountTitle").textContent=mode==="signup"?"Create customer account":"Customer account";
$("accountDescription").textContent=mode==="signup"?"Create an account to keep your orders linked to you. Guest checkout remains available.":"Sign in or create an account. You can also continue ordering as a guest.";
$("customerAuthSubmit").textContent=mode==="signup"?"Create account":"Sign in";
$("customerPassword").autocomplete=mode==="signup"?"new-password":"current-password";
$("toggleCustomerAuth").textContent=mode==="signup"?"Already have an account? Sign in":"Create an account";
$("forgotCustomerPassword").hidden=mode!=="signin";
$("customerAuthError").textContent="";
}
function updateCustomerAccountUI(user,refreshOrderHistory){
var accountButton=$("accountOpen");
if(!accountButton)return;
if(customerPasswordRecoveryActive)return;
var signedIn=Boolean(user&&!user.is_anonymous);
accountButton.textContent=signedIn?"Account":"Sign in";
$("customerAuthForm").hidden=signedIn;
$("customerAccountActions").hidden=!signedIn;
$("customerAccountEmail").textContent=signedIn?user.email:"";
loadCustomerOrderHistory(signedIn?user:null,refreshOrderHistory===true);
}
async function loadCustomerOrderHistory(user,forceRefresh){
var section=$("customerOrderHistorySection"),container=$("customerOrderHistory");
if(!section||!container)return;
if(!user||user.is_anonymous){
customerOrderHistoryRequest++;
customerOrderHistoryUserId=null;customerOrderHistoryLoaded=false;
section.hidden=true;container.innerHTML="";
return;
}
section.hidden=false;
if(customerOrderHistoryUserId!==user.id){
customerOrderHistoryRequest++;
customerOrderHistoryUserId=user.id;customerOrderHistoryLoaded=false;
}
if(!forceRefresh&&customerOrderHistoryLoaded)return;
var request=++customerOrderHistoryRequest;
container.innerHTML='<p class="sub">Loading order history…</p>';
try{
var result=await supabaseClient.from("delivery_orders")
.select("id,service_type,pickup_address,destination,details,items,total,delivery_fee,payment_method,status,created_at,delivered_at")
.eq("customer_id",user.id)
.order("created_at",{ascending:false});
if(result.error)throw result.error;
if(request!==customerOrderHistoryRequest||customerOrderHistoryUserId!==user.id)return;
if(!result.data.length){
container.innerHTML='<p class="sub">No orders yet.</p>';
customerOrderHistoryLoaded=true;
return;
}
var html="";
result.data.forEach(function(row){
var createdAt=row.created_at?new Date(row.created_at):null;
var placedAt=createdAt&&!isNaN(createdAt.getTime())?createdAt.toLocaleString():"Time unavailable";
var deliveredAt=row.delivered_at?new Date(row.delivered_at):null;
var deliveredTime=deliveredAt&&!isNaN(deliveredAt.getTime())?deliveredAt.toLocaleString():null;
var deliveryFee=row.payment_method==="Quote required"?"Quote pending":kes(Number(row.delivery_fee||0));
var status=esc(statusName(row.status||"unknown"));
var dates='<small>Placed: '+esc(placedAt)+' · Delivery fee: '+esc(deliveryFee)+'</small>';
if(deliveredTime)dates+='<small>Delivered: '+esc(deliveredTime)+'</small>';
html+='<details class="customer-order-record"><summary><span class="customer-order-record-heading"><b>Order #'+esc(row.id)+'</b><span class="history-order-status">'+status+'</span></span>'+dates+'</summary>'+
'<div class="customer-order-record-details">'+
'<p><b>Service:</b> '+esc(row.service_type||"Delivery")+'</p>'+
'<p><b>Pickup:</b> '+esc(row.pickup_address||"Not supplied")+'<br><b>Destination:</b> '+esc(row.destination||"Not supplied")+'</p>'+
'<p><b>Items/details:</b><br>'+orderItemsText(row.items)+(row.details?'<br>'+esc(row.details):"")+'</p>'+
'<p><b>Delivery fee:</b> '+esc(deliveryFee)+'<br><b>Total:</b> '+kes(Number(row.total||0))+'<br><b>Payment:</b> '+esc(row.payment_method||"Not specified")+'</p>'+
'</div></details>';
});
container.innerHTML=html;
customerOrderHistoryLoaded=true;
}catch(error){
console.error("Could not load customer order history:",error);
if(request!==customerOrderHistoryRequest||customerOrderHistoryUserId!==user.id)return;
container.innerHTML='<p class="err">Could not load order history. Check your connection and try again.</p>';
}
}
function passwordRecoveryRedirectUrl(){
var url=new URL(location.href);
url.search="";
url.hash="";
return url.toString();
}
function passwordResetRequestErrorMessage(error){
var message=error&&error.message?error.message:"Could not request a password reset. Please try again.";
if(message.toLowerCase().indexOf("email rate limit exceeded")>=0)return "Supabase has temporarily limited password reset emails. Wait for the email limit to reset before trying again.";
return message;
}
function showCustomerPasswordRecovery(){
customerPasswordRecoveryActive=true;
$("accountTitle").textContent="Reset your password";
$("accountDescription").textContent="Choose a new password for your account.";
$("customerAuthForm").hidden=true;
$("customerAccountActions").hidden=true;
$("customerPasswordRecoveryForm").hidden=false;
if(!$("accountDialog").open)$("accountDialog").showModal();
}
function openCustomerAccount(){
var dialog=$("accountDialog");
if(!dialog)return;
if(customerPasswordRecoveryActive){showCustomerPasswordRecovery();return}
setCustomerAuthMode("signin");
if(supabaseClient){
supabaseClient.auth.getSession().then(function(result){
if(result.error){console.error("Could not check customer sign-in:",result.error);$("customerAuthError").textContent="Could not check your account. Please try again."}
else updateCustomerAccountUI(result.data.session&&result.data.session.user,true);
});
}else updateCustomerAccountUI(null);
dialog.showModal();
}
async function refreshCustomerOrderHistory(button){
button.disabled=true;
try{
if(!supabaseClient)throw new Error("The account service did not load.");
var result=await supabaseClient.auth.getSession();
if(result.error)throw result.error;
var user=result.data.session&&result.data.session.user;
await loadCustomerOrderHistory(user&&!user.is_anonymous?user:null,true);
}catch(error){
console.error("Could not refresh customer order history:",error);
$("customerOrderHistory").innerHTML='<p class="err">Could not refresh order history. Check your connection and try again.</p>';
}finally{
button.disabled=false;
}
}
async function requestCustomerPasswordReset(){
var emailInput=$("customerEmail"),errorNode=$("customerAuthError"),button=$("forgotCustomerPassword");
errorNode.textContent="";
if(!emailInput.reportValidity())return;
if(!supabaseClient){errorNode.textContent="The account service did not load. Check your connection and try again.";return}
button.disabled=true;button.textContent="Sending reset link…";
try{
var result=await supabaseClient.auth.resetPasswordForEmail(emailInput.value.trim(),{redirectTo:passwordRecoveryRedirectUrl()});
if(result.error)throw result.error;
errorNode.textContent="If an account exists for this email, a password reset link will be sent.";
}catch(error){
console.error("Could not request customer password reset:",error);
errorNode.textContent=passwordResetRequestErrorMessage(error);
}finally{
button.disabled=false;button.textContent="Forgot password?";
}
}
async function submitCustomerPasswordRecovery(e){
e.preventDefault();
var errorNode=$("customerPasswordRecoveryError"),button=$("customerPasswordRecoverySubmit");
var password=$("customerNewPassword").value,confirmation=$("customerConfirmPassword").value;
errorNode.textContent="";
if(password!==confirmation){errorNode.textContent="The passwords do not match.";return}
if(!supabaseClient){errorNode.textContent="The account service did not load. Check your connection and try again.";return}
button.disabled=true;button.textContent="Updating password…";
try{
var result=await supabaseClient.auth.updateUser({password:password});
if(result.error)throw result.error;
var signOut=await supabaseClient.auth.signOut();
if(signOut.error){
console.error("Customer password was updated, but sign-out failed:",signOut.error);
errorNode.textContent="Your password was updated, but the recovery session could not be closed. Reload the page before signing in again.";
customerPasswordRecoveryActive=false;
return;
}
customerPasswordRecoveryActive=false;
updateCustomerAccountUI(null);
$("customerPasswordRecoveryForm").reset();
$("customerPasswordRecoveryForm").hidden=true;
$("customerAuthForm").hidden=false;
setCustomerAuthMode("signin");
$("customerAuthError").textContent="Password updated. Sign in with your new password.";
$("customerPassword").value="";
}catch(error){
console.error("Could not update customer password:",error);
errorNode.textContent=error.message||"Could not update the password. Open the reset link again or request a new one.";
}finally{
button.disabled=false;button.textContent="Update password";
}
}
async function submitCustomerAuth(e){
e.preventDefault();
var errorNode=$("customerAuthError"),button=$("customerAuthSubmit");
errorNode.textContent="";
button.disabled=true;
button.textContent=customerAuthMode==="signup"?"Creating account…":"Signing in…";
try{
if(!supabaseClient)throw new Error("The account service did not load. Check your connection and try again.");
var email=$("customerEmail").value.trim(),password=$("customerPassword").value;
if(customerAuthMode==="signup"){
var sessionResult=await supabaseClient.auth.getSession();
if(sessionResult.error)throw sessionResult.error;
var activeUser=sessionResult.data.session&&sessionResult.data.session.user,result;
if(activeUser&&!activeUser.is_anonymous)throw new Error("You are already signed in. Sign out before creating another account.");
if(activeUser){
result=await supabaseClient.auth.updateUser({email:email,password:password},{emailRedirectTo:location.href});
if(result.error)throw result.error;
if(result.data.user&&!result.data.user.is_anonymous&&sessionResult.data.session){
$("accountDialog").close();toast("Your account is ready.");
}else{
errorNode.textContent="Check your email to confirm the address, then sign in. Orders from this guest session stay linked to this account.";
}
}else{
result=await supabaseClient.auth.signUp({email:email,password:password,options:{emailRedirectTo:location.href}});
if(result.error)throw result.error;
if(result.data.session){
$("accountDialog").close();toast("Your account is ready.");
}else{
errorNode.textContent="Check your email to confirm your account, then sign in.";
}
}
}else{
var signInResult=await supabaseClient.auth.signInWithPassword({email:email,password:password});
if(signInResult.error)throw signInResult.error;
$("customerPassword").value="";
$("accountDialog").close();toast("Signed in successfully.");
}
}catch(error){
console.error("Customer account action failed:",error);
errorNode.textContent=error.message||"Could not complete the account request. Please try again.";
}finally{
button.disabled=false;
button.textContent=customerAuthMode==="signup"?"Create account":"Sign in";
}
}
async function signOutCustomer(){
if(!supabaseClient)return;
var result=await supabaseClient.auth.signOut();
if(result.error){
console.error("Customer sign-out failed:",result.error);
$("customerAuthError").textContent="Could not sign out. Please try again.";
return;
}
$("accountDialog").close();toast("Signed out.");
}
async function installPwa(){
if(!pendingPwaInstall)return;
try{
await pendingPwaInstall.prompt();
await pendingPwaInstall.userChoice;
pendingPwaInstall=null;
var button=$("installApp");
if(button)button.hidden=true;
}catch(error){
console.error("Could not prompt to install the app:",error);
}
}
async function sendCustomRequest(e){
e.preventDefault();
var name=$("rqName").value.trim(),phone=$("rqPhone").value.replace(/\s/g,""),service=$("rqService").value;
var pickup=$("rqPickup").value.trim(),destination=$("rqDestination").value.trim();
var details=$("rqDetails").value.trim(),preferred=$("rqTime").value;
var err=$("rqError");err.textContent="";
if(name.length<2)return err.textContent="Enter your name.";
if(!/^(0|\+?254)[17]\d{8}$/.test(phone))return err.textContent="Enter a valid Kenyan phone number.";
if(!service||pickup.length<3||destination.length<3||details.length<5||!preferred)return err.textContent="Complete all request details.";
if(!$("rqConsent").checked)return err.textContent="Please agree to the delivery terms and privacy notice.";
var button=$("rqSend"),whatsAppWindow=window.open("about:blank","_blank");
if(!whatsAppWindow)return err.textContent="Allow pop-ups to continue to WhatsApp.";
button.disabled=true;button.textContent="Saving request…";
try{
var user=await customerUser();
var result=await supabaseClient.from("delivery_orders").insert({
customer_id:user.id,
customer_name:name,
phone:phone,
service_type:service,
pickup_address:pickup,
destination:destination,
details:details,
preferred_time:new Date(preferred).toISOString(),
items:[],
subtotal:0,
delivery_fee:0,
total:0,
payment_method:"Quote required"
}).select("id").single();
if(result.error)throw result.error;
var message=[
"Hello Beshte Yangu, I submitted delivery request #"+result.data.id+". Please confirm the price and availability.",
"Name: "+name,
"Phone: "+phone,
"Service: "+service,
"Pickup: "+pickup,
"Destination: "+destination,
"Details: "+details,
"Preferred time: "+new Date(preferred).toLocaleString(),
"Please confirm the price and availability before dispatch."
].join("\n");
whatsAppWindow.location.href=whatsAppUrl("0735198313",message);
$("requestForm").reset();
toast("Request saved. Send the prepared WhatsApp message to finish.");
}catch(error){
console.error("Could not save delivery request:",error);
whatsAppWindow.close();
err.textContent="Could not save your request. Check the Supabase setup and try again.";
}finally{
button.disabled=false;button.textContent="Request a quote on WhatsApp";
}
}
async function customerUser(){
if(!supabaseClient)throw new Error("Supabase client library did not load.");
var sessionResult=await supabaseClient.auth.getSession();
if(sessionResult.error)throw sessionResult.error;
if(sessionResult.data.session)return sessionResult.data.session.user;
var signInResult=await supabaseClient.auth.signInAnonymously();
if(signInResult.error)throw signInResult.error;
return signInResult.data.user;
}
async function place(){
var name=$("cn").value.trim(),phone=$("cp").value.replace(/\s/g,""),destinationText=$("cl").value.trim();
var customDetails=$("customPickupDetails").value.trim(),pickupText=$("customPickupLocation").value.trim(),cartKeys=Object.keys(cart);
var pickup=locationPinFromText(pickupText),destination=locationPinFromText(destinationText);
if(name.length<2)return $("cerr").textContent="Enter your name.";
if(!/^(0|\+?254)[17]\d{8}$/.test(phone))return $("cerr").textContent="Enter a valid Kenyan phone number, like 0712345678.";
if(destinationText.length<4)return $("cerr").textContent="Add a destination address or landmark.";
if(pickupText.length<3)return $("cerr").textContent="Add a pickup address or landmark.";
if(customDetails.length<5)return $("cerr").textContent="Describe the parcel or errand in a little more detail.";
if(!cartKeys.length&&!selectedService&&!customPickupMode)return $("cerr").textContent="Choose a delivery or errand service first.";
if(!pickup||!destination)return $("cerr").textContent="Choose both pickup and destination pins to calculate the delivery fee.";
var quoteMatches=currentDeliveryQuote&&pickup&&destination&&currentDeliveryQuote.pickup.latitude===pickup.latitude&&currentDeliveryQuote.pickup.longitude===pickup.longitude&&currentDeliveryQuote.destination.latitude===destination.latitude&&currentDeliveryQuote.destination.longitude===destination.longitude;
if(!quoteMatches)return $("cerr").textContent="Wait for the road-distance quote to finish, then try again.";
var button=$("place");button.disabled=true;button.textContent="Placing order…";$("cerr").textContent="";
try{
await customerUser();
var itemRows=cartKeys.map(function(key){var item=find(key);return{name:item.n,shop:item.v.name,quantity:cart[key],unit_price:item.p}});
var subtotalAmount=sub(),shops=cartShops(),shopName=shops.join(", ");
var serviceType=selectedService?selectedService.cat:"shop_order";
var pickupAddress=shopName?shopName+"; "+pickupText:pickupText;
var result=await supabaseClient.functions.invoke("delivery-pricing",{body:{
action:"create-order",
manual_quote:false,
pickup:pickup,
destination:destination,
order:{
customer_name:name,
phone:phone,
service_type:serviceType,
pickup_address:pickupAddress,
destination:destinationText,
details:customDetails,
preferred_time:"As soon as possible",
items:itemRows,
subtotal:subtotalAmount,
payment_method:$("cm").value
}
}});
if(result.error)throw result.error;
var created=result.data&&result.data.order;
if(!created)throw new Error("The order service did not return an order.");
order={id:created.id,status:created.status,rider_id:created.rider_id,delivered_at:created.delivered_at,cancellation_fee:Number(created.cancellation_fee||0),cancellation_stage:created.cancellation_stage||null,cancelled_at:created.cancelled_at||null,name:name,phone:phone,total:Number(created.total||0),deliveryFee:Number(created.delivery_fee||0),distanceKm:created.distance_km===null?null:Number(created.distance_km),pay:created.payment_method,shop:shopName,location:customerLocation};
try{localStorage.setItem("by_last_order",JSON.stringify({id:order.id,total:order.total}))}catch(error){}
cart={};customPickupMode=false;selectedService=null;count();view="done";drawer();startTrack();
if(customerLocation)await saveCustomerLocation();
}catch(error){
console.error("Could not place order:",error);
$("cerr").textContent=await deliveryErrorMessage(error,"Could not place the order. Check your connection and route-pricing setup, then try again.");
button.disabled=false;button.textContent="Place order";
}
}

var ORDER_STAGES=[["pending","Order received"],["confirmed","Rider accepted"],["preparing","Preparing for pickup"],["dispatched","Rider dispatched to pickup"],["arrived_at_pickup","Rider arrived at pickup"],["picked_up","Item picked up"],["on_the_way","On the way"],["delivered","Delivered"]];
function cancellationFeeFor(status,deliveryFee){
if(["pending","confirmed","preparing","dispatched"].indexOf(status)>=0)return 0;
if(status==="arrived_at_pickup")return Math.round(Number(deliveryFee||0)*0.25);
if(status==="picked_up"||status==="on_the_way")return Number(deliveryFee||0);
return null;
}
function renderCustomerCancellation(){
var actions=$("cancelOrderActions"),notice=$("cancelOrderNotice"),button=$("cancelOrderButton");
if(!actions||!notice||!button)return;
if(!order||!order.status||order.status==="delivered"){
actions.hidden=true;
return;
}
actions.hidden=false;
button.hidden=true;
if(order.status==="cancelled"){
var fee=Number(order.cancellation_fee||0);
notice.textContent=fee>0
?"Order cancelled. Cancellation fee due: "+kes(fee)+"."+(["picked_up","on_the_way"].indexOf(order.cancellation_stage)>=0?" The rider will contact you to arrange the item return.":"")
:"Order cancelled. No cancellation fee is due.";
return;
}
if(order.pay==="Quote required"){
notice.textContent="For custom-quote orders, call support to request cancellation.";
return;
}
var feeDue=cancellationFeeFor(order.status,order.deliveryFee);
if(feeDue===null){
notice.textContent="Contact support to request cancellation at this order stage.";
return;
}
button.hidden=false;
notice.textContent=feeDue===0
?"Cancellation is free before the rider arrives at pickup."
:order.status==="arrived_at_pickup"
?"Cancellation now costs "+kes(feeDue)+" (25% of the delivery fee)."
:"Cancellation after pickup costs the full delivery fee: "+kes(feeDue)+". If cancelled, the rider will contact you to arrange the item return.";
}
function renderOrderProgress(status,riderId,deliveredAt,cancellationFee,cancellationStage,cancelledAt){
if(!order)return;
order.status=status;order.rider_id=riderId;order.delivered_at=deliveredAt;
order.cancellation_fee=Number(cancellationFee||0);order.cancellation_stage=cancellationStage||null;order.cancelled_at=cancelledAt||null;
if(status==="cancelled"){
if(locationWatch!==null&&navigator.geolocation)navigator.geolocation.clearWatch(locationWatch);
locationWatch=null;locationSharing=false;updateLocationUI();
}
var idx=ORDER_STAGES.findIndex(function(stage){return stage[0]===status});
if(idx<0)idx=0;
var label=status==="cancelled"?"Cancelled":ORDER_STAGES[idx][1];
$("tsub").textContent="Order #"+order.id+" · "+label+(status==="delivered"&&deliveredAt?" at "+new Date(deliveredAt).toLocaleString():"");
$("eta").textContent=status==="delivered"?"Delivery complete":status==="cancelled"?"Order cancelled":"Status: "+label;
$("rname").textContent=riderId?"Beshte Yangu Rider":"Rider not assigned";
$("rinfo").textContent=riderId?"Your delivery partner":"Waiting for the rider to accept";
var html="";
if(status==="cancelled")html='<li class="now">Order cancelled</li>';
else ORDER_STAGES.forEach(function(stage,i){html+='<li class="'+(i<idx||status==="delivered"?"done":i===idx?"now":"")+'">'+stage[1]+"</li>"});
$("steps").innerHTML=html;
renderCustomerCancellation();
}
async function cancelCustomerOrder(button){
if(!order)return;
if(!supabaseClient){
$("cancelOrderNotice").textContent="The cancellation service is unavailable. Please contact support.";
return;
}
var expectedStatus=order.status,feeDue=cancellationFeeFor(expectedStatus,order.deliveryFee);
if(order.pay==="Quote required"||feeDue===null)return;
var confirmation=feeDue===0
?"Cancel this order? Cancellation is free before the rider arrives at pickup."
:expectedStatus==="arrived_at_pickup"
?"Cancel this order? A fee of "+kes(feeDue)+" (25% of the delivery fee) will be recorded as due."
:"Cancel this order? The full delivery fee of "+kes(feeDue)+" will be recorded as due. The rider will contact you to arrange the item return.";
if(!window.confirm(confirmation))return;
button.disabled=true;
var notice=$("cancelOrderNotice");
notice.textContent="Cancelling order…";
try{
var result=await supabaseClient.rpc("cancel_customer_order",{requested_order_id:order.id,expected_status:expectedStatus});
if(result.error)throw result.error;
var cancellation=Array.isArray(result.data)?result.data[0]:result.data;
if(!cancellation)throw new Error("The cancellation service did not return a result.");
renderOrderProgress("cancelled",order.rider_id,order.delivered_at,cancellation.fee_due,cancellation.status_before_cancellation,cancellation.cancellation_recorded_at);
toast(Number(cancellation.fee_due||0)>0?"Order cancelled. Fee due: "+kes(Number(cancellation.fee_due))+".":"Order cancelled with no fee.");
}catch(error){
console.error("Could not cancel customer order:",error);
notice.textContent=error&&error.message?error.message:"Could not cancel the order. Please try again or contact support.";
}finally{
button.disabled=false;
}
}
function renderRiderLocation(location){
var status=$("riderLocationStatus"),map=$("riderMap"),message=$("riderMapMessage"),link=$("openRiderMap");
if(!status||!map||!message||!link)return;
if(location&&riderLocationData&&new Date(location.updated_at).getTime()<new Date(riderLocationData.updated_at).getTime())return;
riderLocationData=location||null;
if(!location){
status.textContent="Rider location is not available yet.";
map.hidden=true;map.removeAttribute("src");message.hidden=false;link.hidden=true;
return;
}
var latitude=Number(location.latitude),longitude=Number(location.longitude),updatedAt=new Date(location.updated_at);
if(!isFinite(latitude)||latitude < -90||latitude > 90||!isFinite(longitude)||longitude < -180||longitude > 180||isNaN(updatedAt.getTime())){
status.textContent="The rider's location update is invalid.";
map.hidden=true;map.removeAttribute("src");message.hidden=false;link.hidden=true;
return;
}
var age=Math.max(0,Date.now()-updatedAt.getTime()),live=location.is_sharing&&age<90000;
status.textContent=live
?"Live rider location · updated "+Math.max(1,Math.floor(age/1000))+" seconds ago."
:(location.is_sharing?"Rider location is stale · last updated ":"Rider stopped sharing · last updated ")+updatedAt.toLocaleString();
var lat=latitude.toFixed(6),lng=longitude.toFixed(6),latSpan=0.02,lngSpan=latSpan/Math.max(0.2,Math.cos(latitude*Math.PI/180));
var bbox=[longitude-lngSpan/2,latitude-latSpan/2,longitude+lngSpan/2,latitude+latSpan/2].join(",");
map.src="https://www.openstreetmap.org/export/embed.html?bbox="+encodeURIComponent(bbox)+"&layer=mapnik&marker="+encodeURIComponent(lat+","+lng);
map.hidden=false;message.hidden=true;
link.href="https://www.openstreetmap.org/?mlat="+encodeURIComponent(lat)+"&mlon="+encodeURIComponent(lng)+"#map=16/"+lat+"/"+lng;
link.hidden=false;
}
function startTrack(){
if(!order)return;
if(orderChannel){supabaseClient.removeChannel(orderChannel);orderChannel=null}
if(riderLocationChannel){supabaseClient.removeChannel(riderLocationChannel);riderLocationChannel=null}
if($("trackLocation"))$("trackLocation").innerHTML=locationPanel();
renderOrderProgress(order.status||"pending",order.rider_id||null,order.delivered_at||null,order.cancellation_fee||0,order.cancellation_stage||null,order.cancelled_at||null);
renderRiderLocation(null);
if(riderLocationFreshnessTimer)clearInterval(riderLocationFreshnessTimer);
riderLocationFreshnessTimer=setInterval(function(){if(riderLocationData)renderRiderLocation(riderLocationData)},15000);
if(!supabaseClient)return;
orderChannel=supabaseClient.channel("order-status-"+order.id)
.on("postgres_changes",{event:"UPDATE",schema:"public",table:"delivery_orders",filter:"id=eq."+order.id},function(payload){
renderOrderProgress(payload.new.status,payload.new.rider_id,payload.new.delivered_at,payload.new.cancellation_fee,payload.new.cancellation_stage,payload.new.cancelled_at);
if(payload.new.status==="cancelled")renderRiderLocation(null);
if(payload.new.status==="delivered")toast("Your delivery is complete.");
})
.subscribe();
riderLocationChannel=supabaseClient.channel("rider-location-"+order.id)
.on("postgres_changes",{event:"*",schema:"public",table:"rider_locations",filter:"order_id=eq."+order.id},function(payload){
if(order.status==="cancelled"){renderRiderLocation(null);return}
renderRiderLocation(payload.new);
})
.subscribe();
if(order.status==="cancelled")return;
supabaseClient.from("rider_locations").select("latitude,longitude,is_sharing,updated_at").eq("order_id",order.id).maybeSingle().then(function(result){
if(result.error){console.error("Could not load rider location:",result.error);$("riderLocationStatus").textContent="Could not load the rider's location.";return}
renderRiderLocation(result.data);
});
}
async function restoreLastOrder(){
var savedOrder;
try{
savedOrder=JSON.parse(localStorage.getItem("by_last_order")||"null");
}catch(error){
console.error("Could not read the saved order reference:",error);
return;
}
if(!savedOrder||typeof savedOrder.id!=="string"||!savedOrder.id)return;
$("tsub").textContent="Restoring your last order…";
try{
await customerUser();
var result=await supabaseClient.from("delivery_orders")
.select("id,customer_name,phone,total,delivery_fee,distance_km,payment_method,status,rider_id,delivered_at,cancellation_fee,cancellation_stage,cancelled_at")
.eq("id",savedOrder.id)
.maybeSingle();
if(result.error)throw result.error;
if(!result.data){
$("tsub").textContent="Your last order is unavailable for this account.";
return;
}
var row=result.data;
order={
id:row.id,
status:row.status,
rider_id:row.rider_id,
delivered_at:row.delivered_at,
cancellation_fee:Number(row.cancellation_fee||0),
cancellation_stage:row.cancellation_stage||null,
cancelled_at:row.cancelled_at||null,
name:row.customer_name,
phone:row.phone,
total:Number(row.total||0),
deliveryFee:Number(row.delivery_fee||0),
distanceKm:row.distance_km===null||row.distance_km===undefined?null:Number(row.distance_km),
pay:row.payment_method,
shop:"",
location:null
};
view="done";
startTrack();
$("track").scrollIntoView({behavior:"smooth"});
}catch(error){
console.error("Could not restore the last order:",error);
$("tsub").textContent="Could not reload your last order. Check your connection and try again.";
}
}
function statusName(status){
if(status==="cancelled")return "Cancelled";
var stage=ORDER_STAGES.filter(function(item){return item[0]===status})[0];
return stage?stage[1]:status;
}
function orderItemsText(items){
if(!Array.isArray(items)||!items.length)return "No catalog items; see pickup details below.";
return items.map(function(item){
return esc(item.name||"Item")+" × "+Number(item.quantity||1)+" — "+kes(Number(item.unit_price||0));
}).join("<br>");
}
function nextDeliveryStatus(status){
var next={confirmed:"preparing",preparing:"dispatched",dispatched:"arrived_at_pickup",arrived_at_pickup:"picked_up",picked_up:"on_the_way",on_the_way:"delivered"};
return next[status]||null;
}
function queryWithTimeout(query,description){
return new Promise(function(resolve,reject){
var timer=setTimeout(function(){reject(new Error("Timed out while "+description+". Check your connection and Supabase permissions."))},15000);
query.then(function(result){clearTimeout(timer);resolve(result)},function(error){clearTimeout(timer);reject(error)});
});
}
async function loadRiderOrders(){
if(!riderUser)return;
var errorNode=$("riderDashboardError"),list=$("riderOrders");
var previousOrders=list.innerHTML.trim();
errorNode.textContent="";
if(!previousOrders)list.innerHTML="<p>Loading orders…</p>";
try{
var result=await queryWithTimeout(riderClient.from("delivery_orders")
.select("id,customer_name,phone,service_type,pickup_address,destination,details,preferred_time,items,subtotal,delivery_fee,distance_km,total,payment_method,status,rider_id,created_at,delivered_at,cancellation_fee,cancellation_stage,cancelled_at")
.order("created_at",{ascending:false}),"loading delivery orders");
if(result.error)throw result.error;
var locationResult=await queryWithTimeout(riderClient.from("delivery_locations").select("order_id,latitude,longitude,is_sharing,updated_at"),"loading customer locations");
if(locationResult.error)throw locationResult.error;
var locations={};
locationResult.data.forEach(function(location){locations[location.order_id]=location});
var riderLocationResult=await queryWithTimeout(riderClient.from("rider_locations").select("order_id,latitude,longitude,is_sharing,updated_at"),"loading rider locations");
if(riderLocationResult.error)throw riderLocationResult.error;
var riderLocations={};
riderLocationResult.data.forEach(function(location){riderLocations[location.order_id]=location});
var today=new Date().toLocaleDateString();
var openCount=0,activeCount=0,completedToday=0,completedTotal=0,completedFees=0;
result.data.forEach(function(row){
var isAssigned=row.rider_id===riderUser.id;
if(!row.rider_id&&row.status==="pending")openCount++;
if(isAssigned&&row.status!=="delivered"&&row.status!=="cancelled")activeCount++;
if(isAssigned&&row.status==="delivered"){
completedTotal++;
completedFees+=Number(row.delivery_fee||0);
if(row.delivered_at&&new Date(row.delivered_at).toLocaleDateString()===today)completedToday++;
}
});
$("riderOpenCount").textContent=String(openCount);
$("riderActiveCount").textContent=String(activeCount);
$("riderCompletedToday").textContent=String(completedToday);
$("riderCompletedTotal").textContent=String(completedTotal);
$("riderCompletedFees").textContent=kes(completedFees);
if(!result.data.length){list.innerHTML="<p>No delivery requests yet.</p>";return}
var html="";
result.data.forEach(function(row){
var createdAt=row.created_at?new Date(row.created_at):null;
var placedAt=createdAt&&!isNaN(createdAt.getTime())?createdAt.toLocaleString():"Time unavailable";
var isAssigned=row.rider_id===riderUser.id;
var location=locations[row.id];
var riderLocation=riderLocations[row.id];
var pickupMap=locationMapLink(row.pickup_address,"Open pickup pin");
var destinationMap=locationMapLink(row.destination,"Open destination pin");
var locationHtml=location&&location.is_sharing
?'<p><b>Customer live location:</b> <a target="_blank" rel="noopener noreferrer" href="https://maps.google.com/?q='+encodeURIComponent(location.latitude+","+location.longitude)+'">Open map</a> <small>(updated '+esc(new Date(location.updated_at).toLocaleString())+')</small></p>'
:"";
var action="";
if(!row.rider_id&&row.status==="pending")action='<button class="btn dark" data-claim-order="'+esc(row.id)+'">Accept this delivery</button>';
else if(isAssigned){
var next=nextDeliveryStatus(row.status);
if(next)action='<button class="btn dark" data-advance-order="'+esc(row.id)+'" data-current-status="'+esc(row.status)+'" data-next-status="'+next+'">Mark '+esc(statusName(next).toLowerCase())+'</button>';
}
var canShareLocation=isAssigned&&row.status!=="delivered"&&row.status!=="cancelled";
var gpsLive=riderLocation&&riderLocation.is_sharing&&Date.now()-new Date(riderLocation.updated_at).getTime()<90000;
var sharingThisOrder=riderLocationWatch!==null&&riderLocationOrderId===row.id;
var canStopLocation=sharingThisOrder||(riderLocation&&riderLocation.is_sharing);
var riderLocationHtml=riderLocation
?'<p><b>Your GPS:</b> '+(gpsLive?"Sharing live":"Not currently sharing")+(riderLocation.updated_at?' · last update '+esc(new Date(riderLocation.updated_at).toLocaleString()):"")+'</p>'
:(sharingThisOrder?'<p><b>Your GPS:</b> Waiting for your first location fix…</p>':"");
var gpsButton="";
if(canShareLocation){
gpsButton=canStopLocation
?'<button class="location-btn stop" data-stop-rider-gps="'+esc(row.id)+'">Stop sharing GPS</button>'
:'<button class="location-btn" data-start-rider-gps="'+esc(row.id)+'">Share GPS with customer</button>';
}
var whatsapp=row.phone
?'<button class="location-btn send" data-order-whatsapp="'+esc(row.phone)+'" data-order-id="'+esc(row.id)+'" data-order-status="'+esc(row.status)+'">Message customer on WhatsApp</button>'
:"";
var priceSummary=row.status!=="delivered"
?'Delivery fee will be shown after this delivery is completed.'
:row.payment_method==="Quote required"&&Number(row.delivery_fee||0)<=0
?'Completed delivery fee: Custom quote amount not recorded.'
:'<b>Completed delivery fee:</b> '+kes(Number(row.delivery_fee||0));
var cancellationSummary=row.status==="cancelled"
?'<p><b>Cancelled at:</b> '+esc(row.cancelled_at?new Date(row.cancelled_at).toLocaleString():"Not recorded")+'<br><b>Cancelled during:</b> '+esc(statusName(row.cancellation_stage||"unknown"))+'<br><b>Cancellation fee due:</b> '+kes(Number(row.cancellation_fee||0))+(["picked_up","on_the_way"].indexOf(row.cancellation_stage)>=0?'<br>Contact the customer to arrange the item return.':"")+'</p>'
:"";
html+='<article class="dashboard-order"><div class="dashboard-heading"><div><b>Order #'+esc(row.id)+'</b><small class="order-created">Placed: '+esc(placedAt)+'</small></div><span class="order-status">'+esc(statusName(row.status))+'</span></div>'+
'<details class="dashboard-order-details"><summary>View order details and actions</summary>'+
'<p><b>Customer:</b> '+esc(row.customer_name||"Customer")+' · <a href="tel:'+encodeURIComponent(row.phone||"")+'">'+esc(row.phone||"No phone supplied")+'</a></p>'+
'<p><b>Service:</b> '+esc(row.service_type||"Delivery")+'<br><b>Pickup:</b> '+esc(row.pickup_address||"Not supplied")+(pickupMap?' · '+pickupMap:"")+'<br><b>Destination:</b> '+esc(row.destination||"Not supplied")+(destinationMap?' · '+destinationMap:"")+'</p>'+
'<p><b>Items/details:</b><br>'+orderItemsText(row.items)+(row.details?'<br>'+esc(row.details):"")+'</p>'+
'<p><b>Preferred time:</b> '+esc(row.preferred_time||"Not specified")+'<br>'+priceSummary+(row.delivered_at?'<br><b>Completed:</b> '+esc(new Date(row.delivered_at).toLocaleString()):"")+'</p>'+
cancellationSummary+locationHtml+riderLocationHtml+'<div class="dashboard-actions">'+action+gpsButton+whatsapp+'</div></details></article>';
});
list.innerHTML=html;
}catch(error){
console.error("Could not load rider orders:",error);
if(!previousOrders)list.innerHTML="";
errorNode.textContent="Could not load orders: "+(error&&error.message?error.message:"Check your rider access and Supabase setup.");
}
}
function showRiderPasswordRecovery(){
riderPasswordRecoveryActive=true;
$("riderLoginForm").hidden=true;
$("riderWorkspace").hidden=true;
$("riderPasswordRecoveryForm").hidden=false;
}
async function requestRiderPasswordReset(){
var emailInput=$("riderEmail"),errorNode=$("riderLoginError"),button=$("riderForgotPassword");
errorNode.textContent="";
if(!emailInput.reportValidity())return;
if(!riderClient){errorNode.textContent="The account service did not load. Check your connection and try again.";return}
button.disabled=true;button.textContent="Sending reset link…";
try{
var result=await riderClient.auth.resetPasswordForEmail(emailInput.value.trim(),{redirectTo:passwordRecoveryRedirectUrl()});
if(result.error)throw result.error;
errorNode.textContent="If an account exists for this email, a password reset link will be sent.";
}catch(error){
console.error("Could not request rider password reset:",error);
errorNode.textContent=passwordResetRequestErrorMessage(error);
}finally{
button.disabled=false;button.textContent="Forgot password?";
}
}
async function submitRiderPasswordRecovery(e){
e.preventDefault();
var errorNode=$("riderPasswordRecoveryError"),button=$("riderPasswordRecoverySubmit");
var password=$("riderNewPassword").value,confirmation=$("riderConfirmPassword").value;
errorNode.textContent="";
if(password!==confirmation){errorNode.textContent="The passwords do not match.";return}
if(!riderClient){errorNode.textContent="The account service did not load. Check your connection and try again.";return}
button.disabled=true;button.textContent="Updating password…";
try{
var result=await riderClient.auth.updateUser({password:password});
if(result.error)throw result.error;
var signOut=await riderClient.auth.signOut();
if(signOut.error){
console.error("Rider password was updated, but sign-out failed:",signOut.error);
errorNode.textContent="Your password was updated, but the recovery session could not be closed. Reload the page before signing in again.";
riderPasswordRecoveryActive=false;
return;
}
riderPasswordRecoveryActive=false;
$("riderPasswordRecoveryForm").reset();
$("riderPasswordRecoveryForm").hidden=true;
$("riderLoginForm").hidden=false;
$("riderLoginError").textContent="Password updated. Sign in with your new password.";
}catch(error){
console.error("Could not update rider password:",error);
errorNode.textContent=error.message||"Could not update the password. Open the reset link again or request a new one.";
}finally{
button.disabled=false;button.textContent="Update password";
}
}
async function riderSignIn(e){
e.preventDefault();
var errorNode=$("riderLoginError"),button=$("riderLogin");
errorNode.textContent="";button.disabled=true;button.textContent="Signing in…";
try{
if(!riderClient)throw new Error("Supabase client library did not load.");
var auth=await riderClient.auth.signInWithPassword({email:$("riderEmail").value.trim(),password:$("riderPassword").value});
if(auth.error)throw auth.error;
await activateRiderSession(auth.data.user);
}catch(error){
console.error("Rider sign-in failed:",error);
errorNode.textContent="Sign-in failed or this account is not authorized for the rider dashboard.";
}finally{
button.disabled=false;button.textContent="Sign in";
}
}
async function activateRiderSession(user){
var profile=await riderClient.from("rider_profiles").select("display_name,vehicle_info").eq("user_id",user.id).maybeSingle();
if(profile.error)throw profile.error;
if(!profile.data){
var signOut=await riderClient.auth.signOut();
if(signOut.error)console.error("Could not clear the session for a non-rider account:",signOut.error);
throw new Error("This user is not enabled as the rider.");
}
riderUser=user;riderProfile=profile.data;
$("riderLoginForm").hidden=true;$("riderWorkspace").hidden=false;
$("riderLoginIntro").hidden=true;
$("riderWelcome").textContent=riderProfile.display_name;
$("riderVehicle").textContent=riderProfile.vehicle_info?"Vehicle: "+riderProfile.vehicle_info:"";
$("riderVehicle").hidden=!riderProfile.vehicle_info;
subscribeRiderUpdates();
if("Notification" in window&&Notification.permission==="granted"){
$("riderPushStatus").textContent="Syncing order notifications on this phone…";
syncRiderPushSubscription().catch(function(error){
console.error("Could not sync rider push notifications:",error);
$("riderPushStatus").textContent="Notifications could not sync. Use the button below to retry.";
});
}
await loadRiderOrders();
}
async function restoreRiderSession(){
if(!riderClient)return;
try{
var result=await riderClient.auth.getSession();
if(result.error)throw result.error;
if(riderPasswordRecoveryActive||!result.data.session)return;
await activateRiderSession(result.data.session.user);
}catch(error){
console.error("Could not restore the rider session:",error);
$("riderLoginError").textContent="Could not restore your saved rider session. Please sign in again.";
}
}
async function syncRiderPushSubscription(){
if(!riderUser)throw new Error("Sign in to enable rider notifications.");
if(!("Notification" in window)||!("serviceWorker" in navigator))throw new Error("This browser does not support web push notifications.");
if(!window.isSecureContext)throw new Error("Notifications require the secure HTTPS website.");
if(Notification.permission!=="granted")throw new Error("Allow notifications in your browser settings, then try again.");
if(!window.firebase||!window.FIREBASE_CONFIG||!window.FIREBASE_VAPID_KEY)throw new Error("Firebase messaging is not configured on this page.");
if(!await firebase.messaging.isSupported())throw new Error("This browser does not support Firebase web push notifications.");
if(!firebase.apps.length)firebase.initializeApp(FIREBASE_CONFIG);
var registration=await navigator.serviceWorker.ready;
var messaging=firebase.messaging();
var token=await messaging.getToken({vapidKey:FIREBASE_VAPID_KEY,serviceWorkerRegistration:registration});
if(!token)throw new Error("Firebase did not return a device registration token.");
var result=await riderClient.from("rider_push_subscriptions").upsert({
fcm_token:token,
rider_id:riderUser.id,
updated_at:new Date().toISOString()
},{onConflict:"fcm_token"});
if(result.error)throw result.error;
$("riderPushStatus").textContent="New-order notifications are enabled on this phone.";
var button=$("enableRiderNotifications");
if(button)button.textContent="Notifications enabled";
return token;
}
async function enableRiderNotifications(){
var button=$("enableRiderNotifications"),status=$("riderPushStatus");
button.disabled=true;button.textContent="Enabling notifications…";
try{
if(!("Notification" in window))throw new Error("This browser does not support web notifications.");
var permission=Notification.permission;
if(permission==="default")permission=await Notification.requestPermission();
if(permission!=="granted")throw new Error(permission==="denied"?"Notifications are blocked in this browser. Allow them in site settings, then try again.":"Notification permission was not granted.");
await syncRiderPushSubscription();
button.textContent="Notifications enabled";
}catch(error){
console.error("Could not enable rider notifications:",error);
status.textContent=error&&error.message?error.message:"Could not enable notifications. Check your connection and try again.";
button.textContent="Enable order notifications";
}finally{
button.disabled=false;
}
}
function subscribeRiderUpdates(){
if(riderChannel)riderClient.removeChannel(riderChannel);
riderChannel=riderClient.channel("rider-updates-"+riderUser.id)
.on("postgres_changes",{event:"*",schema:"public",table:"delivery_orders"},function(payload){
if(payload.eventType==="INSERT"&&payload.new&&payload.new.status==="pending"&&!payload.new.rider_id){
var notice=$("riderNewOrderNotice");
notice.textContent="New order #"+payload.new.id+" has arrived. Open its details below to review and accept it.";
notice.hidden=false;
}
if(payload.new&&payload.new.status==="cancelled"&&riderLocationOrderId===payload.new.id){
if(riderLocationWatch!==null&&navigator.geolocation)navigator.geolocation.clearWatch(riderLocationWatch);
riderLocationWatch=null;riderLocationOrderId=null;riderLocationGeneration++;riderLocationSavedOnce=false;
}
loadRiderOrders();
})
.on("postgres_changes",{event:"*",schema:"public",table:"delivery_locations"},function(){loadRiderOrders()})
.subscribe(function(status,error){
var statusNode=$("riderRealtimeStatus");
if(status==="SUBSCRIBED")statusNode.textContent="Live order updates are connected.";
else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT"){
console.error("Rider live updates are unavailable:",error||status);
statusNode.textContent="Live order updates are unavailable. Use Refresh to check for new orders.";
}
});
}
async function riderSignOut(){
if(riderLocationOrderId&&!await stopRiderLocationShare(riderLocationOrderId,false))return;
var result=await riderClient.auth.signOut();
if(result.error){console.error("Rider sign-out failed:",result.error);$("riderDashboardError").textContent="Could not sign out. Please try again.";return}
if(riderChannel){riderClient.removeChannel(riderChannel);riderChannel=null}
riderUser=null;riderProfile=null;
$("riderWorkspace").hidden=true;$("riderLoginIntro").hidden=false;$("riderLoginForm").hidden=false;
$("riderPassword").value="";$("riderOrders").innerHTML="";
}
async function claimDelivery(id,button){
button.disabled=true;
try{
var result=await riderClient.rpc("claim_delivery_order",{requested_order_id:id});
if(result.error)throw result.error;
if(!result.data)throw new Error("Order has already been accepted.");
await loadRiderOrders();
}catch(error){
console.error("Could not accept delivery:",error);
$("riderDashboardError").textContent="Could not accept this delivery. Refresh the list and try again.";
button.disabled=false;
}
}
async function advanceDelivery(id,currentStatus,status,button){
button.disabled=true;
try{
if(status==="delivered"&&!await stopRiderLocationShare(id,false))throw new Error("Could not stop GPS sharing.");
var update={status:status};
if(status==="delivered")update.delivered_at=new Date().toISOString();
var result=await riderClient.from("delivery_orders").update(update).eq("id",id).eq("rider_id",riderUser.id).eq("status",currentStatus).select("id").single();
if(result.error)throw result.error;
await loadRiderOrders();
}catch(error){
console.error("Could not update delivery status:",error);
var errorCode=error&&error.code;
var errorMessage=error&&error.message?error.message:"Unknown database error.";
if(errorCode==="PGRST116")errorMessage="No matching order was updated. Its status may have changed or it may no longer be assigned to you. Refresh the orders and try again.";
else if(errorCode==="42501")errorMessage="The database denied this update. Check the rider status-update permissions and policy in Supabase.";
$("riderDashboardError").textContent="Could not update this delivery"+(errorCode?" ("+errorCode+")":"")+": "+errorMessage;
button.disabled=false;
}
}
async function startRiderLocationShare(id,button){
if(!navigator.geolocation){$("riderDashboardError").textContent="This browser does not support GPS location.";return}
button.disabled=true;
try{
if(riderLocationOrderId&&riderLocationOrderId!==id){
if(!await stopRiderLocationShare(riderLocationOrderId,false))throw new Error("Could not stop the previous GPS share.");
}
riderLocationOrderId=id;
riderLocationSavedOnce=false;
var generation=++riderLocationGeneration;
riderLocationWatch=navigator.geolocation.watchPosition(async function(position){
if(generation!==riderLocationGeneration||riderLocationOrderId!==id)return;
try{
var result=await riderClient.from("rider_locations").upsert({
order_id:id,
latitude:position.coords.latitude,
longitude:position.coords.longitude,
accuracy_m:position.coords.accuracy,
is_sharing:true,
updated_at:new Date().toISOString()
},{onConflict:"order_id"});
if(result.error)throw result.error;
$("riderDashboardError").textContent="";
if(!riderLocationSavedOnce){riderLocationSavedOnce=true;await loadRiderOrders()}
}catch(error){
console.error("Could not save rider location:",error);
$("riderDashboardError").textContent="Could not share GPS. Check your connection and Supabase permissions.";
await stopRiderLocationShare(id,false);
}
},async function(error){
if(generation!==riderLocationGeneration)return;
var message=error.code===1?"Location permission was denied.":error.code===3?"Could not get your location in time.":"Could not find your location.";
$("riderDashboardError").textContent=message;
await stopRiderLocationShare(id,false);
},{enableHighAccuracy:true,maximumAge:5000,timeout:15000});
await loadRiderOrders();
}catch(error){
console.error("Could not start rider GPS sharing:",error);
$("riderDashboardError").textContent="Could not start GPS sharing. Check location permission and try again.";
if(riderLocationOrderId===id){
if(riderLocationWatch!==null)navigator.geolocation.clearWatch(riderLocationWatch);
riderLocationWatch=null;riderLocationOrderId=null;riderLocationGeneration++;
}
button.disabled=false;
}
}
async function stopRiderLocationShare(id,refresh){
if(riderLocationOrderId===id){
if(riderLocationWatch!==null&&navigator.geolocation)navigator.geolocation.clearWatch(riderLocationWatch);
riderLocationWatch=null;riderLocationOrderId=null;riderLocationGeneration++;
}
try{
var result=await riderClient.from("rider_locations").update({is_sharing:false}).eq("order_id",id);
if(result.error)throw result.error;
if(refresh!==false&&riderUser)await loadRiderOrders();
return true;
}catch(error){
console.error("Could not stop rider location sharing:",error);
$("riderDashboardError").textContent="Could not stop GPS sharing on the server. Check your connection and try again.";
return false;
}
}
function sendRiderWhatsAppUpdate(phone,id,status){
var message=status==="pending"
?"Hello, I received your Beshte Yangu request #"+id+". I’ll confirm the delivery price and availability with you before dispatch."
:"Beshte Yangu order #"+id+" update: "+statusName(status)+". Reply here if you need help.";
openWhatsApp(phone,message);
}

document.addEventListener("click",function(e){var t=e.target,d=t.dataset||{};
var accountOpenButton=t.closest&&t.closest("#accountOpen");
var installButton=t.closest&&t.closest("#installApp");
var serviceButton=t.closest&&t.closest("[data-service]");
var mapPickerButton=t.closest&&t.closest("[data-open-map]");
var claimButton=t.closest&&t.closest("[data-claim-order]");
var advanceButton=t.closest&&t.closest("[data-advance-order]");
var whatsappButton=t.closest&&t.closest("[data-order-whatsapp]");
var startGpsButton=t.closest&&t.closest("[data-start-rider-gps]");
var stopGpsButton=t.closest&&t.closest("[data-stop-rider-gps]");
if(accountOpenButton)openCustomerAccount();
else if(installButton)installPwa();
else if(t.id==="closeAccountDialog"||t.id==="accountDialog")$("accountDialog").close();
else if(t.id==="toggleCustomerAuth")setCustomerAuthMode(customerAuthMode==="signin"?"signup":"signin");
else if(t.id==="customerSignOut")signOutCustomer();
else if(mapPickerButton)openLocationMap(mapPickerButton.dataset.openMap,mapPickerButton.dataset.focusSearch==="true");
else if(t.id==="closeMapPicker"||t.id==="mapPicker")closeLocationMap();
else if(t.id==="saveMapLocation")saveSelectedMapLocation();
else if(t.id==="useCurrentMapLocation")useCurrentLocationOnMap();
else if(t.id==="cancelOrderButton")cancelCustomerOrder(t);
else if(claimButton)claimDelivery(claimButton.dataset.claimOrder,claimButton);
else if(advanceButton)advanceDelivery(advanceButton.dataset.advanceOrder,advanceButton.dataset.currentStatus,advanceButton.dataset.nextStatus,advanceButton);
else if(startGpsButton)startRiderLocationShare(startGpsButton.dataset.startRiderGps,startGpsButton);
else if(stopGpsButton){stopGpsButton.disabled=true;stopRiderLocationShare(stopGpsButton.dataset.stopRiderGps,true).then(function(stopped){if(!stopped)stopGpsButton.disabled=false})}
else if(whatsappButton)sendRiderWhatsAppUpdate(whatsappButton.dataset.orderWhatsapp,whatsappButton.dataset.orderId,whatsappButton.dataset.orderStatus);
else if(t.id==="refreshOrders")loadRiderOrders();
else if(t.id==="enableRiderNotifications")enableRiderNotifications();
else if(t.id==="riderLogout")riderSignOut();
else if(serviceButton)chooseService(serviceButton.dataset.service);
else if(d.c){cat=d.c;renderTabs();renderVendors()}
else if(d.k)add(d.k);
else if(d.m){cart[d.m]--;if(cart[d.m]<1)delete cart[d.m];count();drawer()}
else if(d.p){cart[d.p]++;count();drawer()}
else if(t.id==="clr"){cart={};customPickupMode=false;count();drawer()}
else if(t.id==="customPickupOnly")chooseService("errand");
else if(t.id==="tocheck"){view="check";drawer()}
else if(t.id==="place")place();
else if(t.id==="shareLocation")startLocationShare();
else if(t.id==="stopLocation")stopLocationShare();
else if(t.id==="sendLocation")sendLocationToRider();
else if(t.id==="goshop"){closeDrawer();location.hash="shop"}
else if(t.id==="seetrack"){closeDrawer();$("track").scrollIntoView()}
else if(t.closest&&t.closest("#cartOpen"))openDrawer("cart");
else if(t.id==="cx"||t.id==="shade")closeDrawer()});
document.addEventListener("input",function(e){if(e.target.id==="customPickupDetails"||e.target.id==="customPickupLocation"||e.target.id==="cl")sumUp()});
document.addEventListener("keydown",function(e){if(e.key==="Escape"){var picker=$("mapPicker");if(picker&&!picker.hidden)closeLocationMap();else if($("drawer"))closeDrawer()}});
if($("requestForm")){
$("requestForm").addEventListener("submit",sendCustomRequest);
renderTabs();renderVendors();
}
if($("locationSearchForm"))$("locationSearchForm").addEventListener("submit",searchMapLocation);
restoreLastOrder();
if($("customerAuthForm")){
$("customerAuthForm").addEventListener("submit",submitCustomerAuth);
if($("forgotCustomerPassword"))$("forgotCustomerPassword").addEventListener("click",requestCustomerPasswordReset);
if($("customerPasswordRecoveryForm"))$("customerPasswordRecoveryForm").addEventListener("submit",submitCustomerPasswordRecovery);
if($("refreshCustomerOrderHistory"))$("refreshCustomerOrderHistory").addEventListener("click",function(){refreshCustomerOrderHistory(this)});
if(supabaseClient)supabaseClient.auth.onAuthStateChange(function(event,session){
if(event==="PASSWORD_RECOVERY"){showCustomerPasswordRecovery();return}
if(!customerPasswordRecoveryActive)updateCustomerAccountUI(session&&session.user);
});
}
if($("riderLoginForm")){
$("riderLoginForm").addEventListener("submit",riderSignIn);
if($("riderForgotPassword"))$("riderForgotPassword").addEventListener("click",requestRiderPasswordReset);
if($("riderPasswordRecoveryForm"))$("riderPasswordRecoveryForm").addEventListener("submit",submitRiderPasswordRecovery);
if(riderClient){
riderClient.auth.onAuthStateChange(function(event){if(event==="PASSWORD_RECOVERY")showRiderPasswordRecovery()});
restoreRiderSession();
}
}
window.addEventListener("beforeinstallprompt",function(event){
event.preventDefault();pendingPwaInstall=event;
var installButton=$("installApp");if(installButton)installButton.hidden=false;
});
window.addEventListener("appinstalled",function(){
var installButton=$("installApp");if(installButton)installButton.hidden=true;
pendingPwaInstall=null;
});
if("serviceWorker" in navigator&&(location.protocol==="https:"||location.hostname==="localhost"||location.hostname==="127.0.0.1")){
navigator.serviceWorker.register("./service-worker.js").catch(function(error){console.error("Could not register the app service worker:",error)});
}
