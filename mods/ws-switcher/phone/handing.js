// Another agent goes on with the work of one that's there: a hand-off, a second opinion, a fork. Nothing yet: it answers no call.

export class Handing {
  constructor({ reads, starts, start, home, appHome, log = () => {} }) { Object.assign(this, { reads, starts, start, home, appHome, log }); }
}
