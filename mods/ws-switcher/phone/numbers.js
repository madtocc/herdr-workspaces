// What an agent says of itself: its model, how full its context is, what it cost. Nothing yet.

export class AgentNumbers {
  constructor({ reads, home, node, now = Date.now, log = () => {} }) { Object.assign(this, { reads, home, node, now, log }); }
  look() {} // each second
  stop() {}
}
