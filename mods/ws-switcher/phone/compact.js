// A phone has an agent compact its context. Nothing yet: it answers no call.

export class Compacts {
  constructor({ reads, lives, now = Date.now, log = () => {} }) { Object.assign(this, { reads, lives, now, log }); }
}
