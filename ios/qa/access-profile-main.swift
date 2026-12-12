import Foundation
let valid=["https://pos.example.com","https://pos.example.com/"]
let invalid=["http://pos.example.com","https://x.workers.dev","https://x.trycloudflare.com","https://x.pages.dev","https://user@pos.example.com","https://pos.example.com:443","https://pos.example.com/a","https://pos.example.com?x=1","https://pos.example.com#x","https://127.0.0.1","https://pos.example.com.evil.workers.dev"]
for value in valid {precondition(AccessProfile.origin(value)=="https://pos.example.com")}
for value in invalid {precondition(AccessProfile.origin(value)==nil,value)}
let key=String(repeating:"a",count:64)
precondition(AccessProfile(origin:"https://pos.example.com",apiKey:key,clientID:"example.access",clientSecret:"secret").valid)
precondition(!AccessProfile(origin:"https://pos.example.com",apiKey:key,clientID:"a\nb",clientSecret:"secret").valid)
print("Access profile tests passed")
