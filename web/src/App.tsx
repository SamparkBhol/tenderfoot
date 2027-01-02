import { Route, Switch } from "wouter";
import { Bid } from "./pages/Bid";
import { Bids } from "./pages/Bids";
import { Direction } from "./pages/Direction";
import { Example } from "./pages/Example";
import { Home } from "./pages/Home";
import { Matches } from "./pages/Matches";
import { Method } from "./pages/Method";
import { Notice } from "./pages/Notice";
import { Saved } from "./pages/Saved";
import { Search } from "./pages/Search";
import { Shell } from "./parts/Shell";

export function App() {
  return (
    <Shell>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/example" component={Example} />
        <Route path="/bid/:id">{(p) => <Bid key={p.id} id={p.id} />}</Route>
        <Route path="/p/:id/bids">{(p) => <Bids id={p.id} />}</Route>
        <Route path="/p/:id/direction">{(p) => <Direction id={p.id} />}</Route>
        <Route path="/p/:id/saved">{(p) => <Saved id={p.id} />}</Route>
        <Route path="/p/:id">{(p) => <Matches id={p.id} />}</Route>
        <Route path="/notice/:id">{(p) => <Notice id={Number(p.id)} />}</Route>
        <Route path="/search" component={Search} />
        <Route path="/how" component={Method} />
        <Route>
          <section className="page">
            <h1>That page is not here</h1>
            <p>
              <a href="/">Go to the start</a>
            </p>
          </section>
        </Route>
      </Switch>
    </Shell>
  );
}
