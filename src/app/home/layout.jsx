import Header from "../components/Header/Header"
import "../globals.css";

export default function Layout({children}) {
    return(
        <>
            <div className="student-app-root min-h-screen flex flex-col">
              <Header suppressHydrationWarning/>
              <div className="app-shell-content flex-1 w-full min-h-0">{children}</div>
            </div>
        </>
    );
}