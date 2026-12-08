//! Exponential backoff with jitter that is really random per job.
//!
//! tower's `ExponentialBackoff` would do, except for one detail: the retry layer clones
//! the policy (and its backoff) for every job, and the clone copies the random number
//! generator's seed and position. All jobs in one worker would then draw the same
//! "random" delays, and jobs that failed together would retry together.

use std::time::Duration;

use tower::{
    retry::backoff::Backoff,
    util::rng::{HasherRng, Rng},
};

#[derive(Debug)]
pub struct JitteredBackoff {
    first: Duration,
    max: Duration,
    retries: u32,
    rng: HasherRng,
}

impl JitteredBackoff {
    /// Retry `n` (counting from 0) waits `first × 2^n` plus a random part of up to the
    /// same again, never more than `max`.
    pub fn new(first: Duration, max: Duration) -> Self {
        Self {
            first,
            max,
            retries: 0,
            rng: HasherRng::default(),
        }
    }

    pub fn next_delay(&mut self) -> Duration {
        let base = self
            .first
            .checked_mul(2u32.saturating_pow(self.retries))
            .unwrap_or(self.max)
            .min(self.max);
        self.retries = self.retries.saturating_add(1);
        let random = base.mul_f64(self.rng.next_f64());
        (base + random).min(self.max)
    }
}

impl Clone for JitteredBackoff {
    /// Same settings and position, but a fresh random seed.
    fn clone(&self) -> Self {
        Self {
            rng: HasherRng::default(),
            ..*self
        }
    }
}

impl Backoff for JitteredBackoff {
    type Future = tokio::time::Sleep;

    fn next_backoff(&mut self) -> Self::Future {
        tokio::time::sleep(self.next_delay())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delays_double_and_stay_within_bounds() {
        let mut backoff = JitteredBackoff::new(Duration::from_secs(1), Duration::from_secs(10));
        let bounds = [(1, 2), (2, 4), (4, 8), (8, 10), (10, 10)];
        for (low, high) in bounds {
            let delay = backoff.next_delay();
            assert!(
                delay >= Duration::from_secs(low) && delay <= Duration::from_secs(high),
                "{delay:?} not in {low}..={high} s"
            );
        }
    }

    #[test]
    fn clones_draw_different_delays() {
        let template = JitteredBackoff::new(Duration::from_secs(1), Duration::from_secs(60));
        let mut firsts: Vec<Duration> = (0..8).map(|_| template.clone().next_delay()).collect();
        firsts.sort();
        firsts.dedup();
        // Eight draws from a nanosecond-resolution range: a repeat would be a broken RNG.
        assert_eq!(firsts.len(), 8, "clones repeated a delay: {firsts:?}");
    }

    #[tokio::test(start_paused = true)]
    async fn towers_backoff_clones_repeat_their_delays() {
        // The reason this module exists: with tower's own backoff, clones agree.
        use tower::retry::backoff::{ExponentialBackoffMaker, MakeBackoff};
        let template = ExponentialBackoffMaker::new(
            Duration::from_secs(1),
            Duration::from_secs(60),
            1.0,
            HasherRng::default(),
        )
        .unwrap()
        .make_backoff();
        let (mut a, mut b) = (template.clone(), template.clone());
        // `Sleep` only exposes its deadline; the clock is paused, so equal deadlines
        // mean equal delays.
        assert_eq!(a.next_backoff().deadline(), b.next_backoff().deadline());
    }
}
