import {NextRequest, NextResponse} from "next/server"

const PROTECTED_ROUTES: Array<string> = ["/dashboard", "/users", "/roles", "/enquiry", "/customer-support", "/referral-program", "/teams", "/notes", "/calender", "support", "/leads", "/sales/tasks", "/deals", "/quotations", "/contracts", "/renewals", "/projects", "/customer-success", "/invoice", "/telephone", "/prospects", "/task", "/companies", "/plans","/subscriptions"]
export function proxy(request: NextRequest){
    const {pathname} = request.nextUrl

    const accessToken = request.cookies.get("accessToken")?.value
    const refreshToken = request.cookies.get("refreshToken")?.value


    
   
    

    if(PROTECTED_ROUTES.some((item)=> pathname.startsWith(item) && !accessToken)){
       
        const loginUrl = new URL("/login", request.url)

        return NextResponse.redirect(loginUrl)
    }

    if(pathname.startsWith("/login") && accessToken){
        const dashboardUrl = new URL("/dashboard", request.url)
        return NextResponse.redirect(dashboardUrl)
    }

    return NextResponse.next()
}

export const config = {
    matcher: ["/dashboard", "/dashboard/:path*", "/login", "/users", "/users/:path*", "/roles", "/roles/:path*", "/enquiry", "/enquiry:path*", "/customer-support", "/customer-support/:path*", "/referral-program", "/referral-program/:path*", "/teams", "/teams/:path*", "/notes", "/notes/:path*", "/calender", "/calender/:path*", "/support", "/support/:path*", "/leads", "/sales/tasks", "/leads/:path*", "/sales/tasks/:path*", "/deals", "/deals/:path*", "/quotations", "/quotations/:path*", "/contracts", "/contracts/:path*", "/renewals", "/renewals/:path*", "/projects", "/projects/:path*", "/customer-success", "/customer-success/:path*", "/invoice", "/invoice/:path*", "/telephone", "/telephone/:path*", "/prospects", "/prospects/:path*", "/task", "/task/:path*", "/companies", "/companies:path*", "/plans", "/plans/:path*", "/subscriptions", "/subscriptions/:path*"]
}

