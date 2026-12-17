import Foundation
let valid=["https://pos.example.com","https://pos.example.com/"]
let invalid=["http://pos.example.com","https://x.workers.dev","https://x.trycloudflare.com","https://x.pages.dev","https://user@pos.example.com","https://pos.example.com:443","https://pos.example.com/a","https://pos.example.com?x=1","https://pos.example.com#x","https://127.0.0.1","https://pos.example.com.evil.workers.dev"]
for value in valid {precondition(AccessProfile.origin(value)=="https://pos.example.com")}
for value in invalid {precondition(AccessProfile.origin(value)==nil,value)}
let key=String(repeating:"a",count:64)
precondition(AccessProfile(origin:"https://pos.example.com",apiKey:key,clientID:"example.access",clientSecret:"secret").valid)
precondition(!AccessProfile(origin:"https://pos.example.com",apiKey:key,clientID:"a\nb",clientSecret:"secret").valid)
print("Access profile tests passed")

let privateURL="https://192.168.1.2:8766"
precondition(AccessProfile.privateOrigin(privateURL)==privateURL)
precondition(AccessProfile.privateOrigin("https://10.1.2.3:8766/")=="https://10.1.2.3:8766")
for x in ["http://192.168.1.2:8766","https://192.168.1.2","https://192.168.1.2:443","https://192.168.1.2:8766/a","https://127.0.0.1:8766","https://100.64.1.2:8766","https://8.8.8.8:8766","https://192.168.01.2:8766","https://u@192.168.1.2:8766"]{precondition(AccessProfile.privateOrigin(x)==nil,x)}
precondition(AccessProfile(origin:privateURL,apiKey:key,clientID:"private-tls-v1",clientSecret:key).valid)
precondition(!AccessProfile(origin:privateURL,apiKey:key,clientID:"private-tls-v1",clientSecret:"invalid").valid)
precondition(!AccessProfile(origin:privateURL,apiKey:key,clientID:"access",clientSecret:key).valid)
print("Private profile tests passed")

let mobile="https://tars-mobile-qa.example.workers.dev/v1/mobile/12345678-1234-1234-1234-123456789abc/client"
precondition(AccessProfile(origin:mobile,apiKey:key,clientID:"private-tls-v1",clientSecret:key).valid)
for bad in [mobile+"?key=test",mobile+"#fragment",mobile.replacingOccurrences(of:"/client",with:"/agent"),mobile.replacingOccurrences(of:"tars-mobile-qa",with:"tarspos-android"),mobile.replacingOccurrences(of:"https:",with:"http:")] {
    precondition(AccessProfile.privateOrigin(bad)==nil)
}
print("Mobile profile tests passed")
